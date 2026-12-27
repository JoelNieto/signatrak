import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  adoptedSignatures,
  consents,
  documents,
  envelopes,
  fields,
  recipients,
  users,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type SenderFieldRow,
  type SignerFieldRow,
  senderFieldsOf,
  signerFieldsOf,
  type RecipientRow,
  type Transaction,
} from '@signatrak/server/db';
import {
  DATABASE,
  documentKey,
  Notifier,
  queueingNotifications,
  RoutingTurns,
  RuleViolation,
  SigningLinks,
  StateConflict,
  StorageService,
  type Actor,
  type EnvelopeNotification,
} from '@signatrak/server/core';
import { checkFieldTexts, unprintableIn } from '@signatrak/server/pdf';
import { AuditService } from '@signatrak/server/audit';
import {
  canCorrectRecipient,
  computeExpiresAt,
  deriveEnvelopeStatus,
  endOfPanamaDay,
  formatSenderValue,
  isUuid,
  LIMITS,
  normalizeEmail,
  normalizePhone,
  signersToNotify,
  activeSigners,
  validateExpiryExtension,
  validateForSend,
  listCharacters,
  type DraftForSend,
  type SendIssue,
} from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import { rulesOf } from './sender-fields';
import { auditActorFor, lockEnvelopeFor } from './envelope-access';
import { signingRequest } from './notifications';

export interface SendResult {
  envelope: EnvelopeRow;
  /** Recipients notified by this call; 0 when it replays an earlier send (FR-03-042). */
  notified: number;
}

export interface CorrectRecipientInput {
  name?: string;
  email?: string;
  phone?: string | null;
}

/** Work queued inside a transaction and run only once it commits. */
type Outbox = EnvelopeNotification[];

/**
 * Send and everything after it (FR-03-040..057). Every state change and its
 * audit events commit together (XR-05); notifications go out only after the
 * commit, so a rolled-back action never emails anyone.
 */
@Injectable()
export class EnvelopeLifecycleService implements RoutingTurns {
  private readonly logger = new Logger(EnvelopeLifecycleService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly links: SigningLinks,
    private readonly storage: StorageService,
  ) {}

  /* ───────────── Send (FR-03-040..042) ───────────── */

  /** The blocking issues of a draft, for the review step (FR-03-033, FR-03-040). */
  async sendIssues(actor: Actor, envelopeId: string): Promise<SendIssue[]> {
    return this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'send');
      const { issues } = await this.checkSendable(tx, envelope);
      return issues;
    });
  }

  /**
   * FR-03-041: locks documents and fields, records each document's hash, issues
   * links and notifies the first routing group. FR-03-042: retrying with the same
   * idempotency key returns the sent envelope without sending again.
   */
  async send(actor: Actor, envelopeId: string, idempotencyKey: string): Promise<SendResult> {
    const key = idempotencyKey.trim();
    if (key.length < 8 || key.length > 200) throw new RuleViolation('invalidIdempotencyKey');

    const outbox: Outbox = [];
    const result = await this.inTransaction(outbox, async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, null);
      if (envelope.status !== 'draft') {
        if (envelope.sendIdempotencyKey === key) return { envelope, notified: 0 };
        throw new StateConflict('envelopeNotDraft', { status: envelope.status, action: 'send' });
      }
      const { issues, docs, senderValues } = await this.checkSendable(tx, envelope);
      if (issues.length > 0) throw new RuleViolation('cannotSend', { issues });

      const now = new Date();
      const [sent] = await tx
        .update(envelopes)
        .set({
          status: 'sent',
          sentAt: now,
          expiresAt: computeExpiresAt(now, envelope.expiryDays),
          sendIdempotencyKey: key,
          lastActivityAt: now,
        })
        .where(eq(envelopes.id, envelopeId))
        .returning();

      // Stored objects are written once under a per-document key and never
      // overwritten, so the hash of the stored file is the hash at send.
      for (const doc of docs) {
        await tx
          .update(documents)
          .set({ hashAtSend: doc.contentHash })
          .where(eq(documents.id, doc.id));
      }

      const people = await this.recipientsOf(tx, envelopeId);
      const auditActor = auditActorFor(actor);
      // The trail starts at send (FRD-03 "Audit events"); creation is recorded first.
      await this.audit.record(tx, {
        organizationId: sent.organizationId,
        envelopeId,
        type: 'envelope.created',
        actor: auditActor,
        payload: { createdAt: envelope.createdAt.toISOString(), title: envelope.title },
      });
      await this.audit.record(tx, {
        organizationId: sent.organizationId,
        envelopeId,
        type: 'envelope.sent',
        actor: auditActor,
        payload: {
          title: sent.title,
          expiresAt: sent.expiresAt?.toISOString(),
          routingEnabled: sent.routingEnabled,
          documents: docs.map((d) => ({
            id: d.id,
            name: d.name,
            sha256: d.contentHash,
            originalSha256: d.originalHash,
            pages: d.pageCount,
          })),
          recipients: people.map((r) => ({
            id: r.id,
            type: r.type,
            name: r.name,
            email: r.email,
            routingOrder: r.routingOrder,
            verificationMethod: r.verificationMethod,
          })),
          // FRD-05 amendment: the trail shows what the sender filled.
          ...(senderValues.length > 0 ? { senderFields: senderValues } : {}),
        },
      });
      const notified = await this.startTurn(tx, sent, people, outbox);
      return { envelope: sent, notified };
    });
    return result;
  }

  /**
   * Notifies the signers whose routing turn has started and who were not
   * notified yet (FR-03-013, `recipient.notified`). Called at send and, from the
   * signing flow (FRD-04), after each signature.
   */
  async startTurn(
    tx: Transaction,
    envelope: EnvelopeRow,
    people: readonly RecipientRow[],
    outbox: Outbox,
  ): Promise<number> {
    const due = signersToNotify(people, envelope.routingEnabled);
    if (due.length === 0) return 0;
    const senderName = await this.senderName(tx, envelope.senderId);
    const now = new Date();
    for (const r of due) {
      const link = this.links.linkFor(r.id, r.tokenVersion);
      await tx
        .update(recipients)
        .set({ status: 'sent', sentAt: now, accessTokenHash: link.tokenHash })
        .where(eq(recipients.id, r.id));
      await this.audit.record(tx, {
        organizationId: envelope.organizationId,
        envelopeId: envelope.id,
        type: 'recipient.notified',
        actor: { kind: 'system' },
        payload: { recipientId: r.id, name: r.name, email: r.email, routingOrder: r.routingOrder },
      });
      outbox.push(signingRequest('signing_request', envelope, r, link.url, senderName));
    }
    return due.length;
  }

  /* ───────────── After sending ───────────── */

  /**
   * FR-03-052: a manual reminder to a signer whose turn it is (BR-03-09), at
   * most once per hour per recipient (AC-03-10).
   */
  async remind(actor: Actor, recipientId: string, now: Date = new Date()): Promise<RecipientRow> {
    const outbox: Outbox = [];
    const row = await this.inTransaction(outbox, async (tx) => {
      const current = await this.recipientInTenant(tx, actor, recipientId);
      const envelope = await lockEnvelopeFor(tx, actor, current.envelopeId, 'remind');
      const people = await this.recipientsOf(tx, envelope.id);
      const recipient = activeSigners(people, envelope.routingEnabled).find(
        (r) => r.id === recipientId,
      );
      if (!recipient || recipient.status === 'pending') {
        throw new RuleViolation('notRecipientsTurn', { nombre: current.name });
      }
      if (
        recipient.lastReminderAt &&
        now.getTime() - recipient.lastReminderAt.getTime() < LIMITS.manualReminderCooldownMs
      ) {
        throw new RuleViolation('remindTooSoon', { nombre: recipient.name });
      }
      const [updated] = await tx
        .update(recipients)
        .set({ lastReminderAt: now })
        .where(eq(recipients.id, recipientId))
        .returning();
      await this.audit.record(tx, {
        organizationId: envelope.organizationId,
        envelopeId: envelope.id,
        type: 'recipient.reminded',
        actor: auditActorFor(actor),
        payload: { recipientId, email: recipient.email, automatic: false },
      });
      const link = this.links.linkFor(recipient.id, recipient.tokenVersion);
      outbox.push(
        signingRequest(
          'reminder',
          envelope,
          recipient,
          link.url,
          await this.senderName(tx, envelope.senderId),
        ),
      );
      return updated;
    });
    return row;
  }

  /**
   * FR-03-053: fixes a pending recipient's name, email or phone. Bumping the
   * token version revokes the old link (AC-03-08); if the recipient's turn had
   * started they get a new request, and a changed email gets a notice. What was
   * done under the old link is not kept (BR-04-13): whoever opens the new one
   * consents, signs and fills for themselves. The audit trail keeps the record.
   */
  async correctRecipient(
    actor: Actor,
    recipientId: string,
    input: CorrectRecipientInput,
  ): Promise<RecipientRow> {
    const outbox: Outbox = [];
    let images: string[] = [];
    const row = await this.inTransaction(outbox, async (tx) => {
      const current = await this.recipientInTenant(tx, actor, recipientId);
      const envelope = await lockEnvelopeFor(tx, actor, current.envelopeId, 'correctRecipient');
      if (!canCorrectRecipient(current.status)) {
        throw new StateConflict('recipientNotCorrectable', { status: current.status }); // BR-03-08, AC-03-09
      }

      const name = input.name !== undefined ? input.name.trim() : current.name;
      if (!name) throw new RuleViolation('recipientNameRequired');
      if (name.length > LIMITS.maxNameLength) {
        throw new RuleViolation('recipientNameTooLong', { max: LIMITS.maxNameLength });
      }
      if (name !== current.name) {
        // BR-09-11: the new name must print in this signer's Nombre fields.
        const placed = await tx
          .select()
          .from(fields)
          .where(and(eq(fields.envelopeId, envelope.id), eq(fields.recipientId, recipientId)));
        const [bad] = await this.unprintableTexts(
          [{ ...current, name }],
          signerFieldsOf(placed).filter((f) => f.type === 'name'),
        );
        if (bad?.characters.length) {
          throw new RuleViolation('nameUnprintable', {
            caracteres: listCharacters(bad.characters),
          });
        }
      }
      const email = input.email !== undefined ? normalizeEmail(input.email) : current.email;
      if (!email) throw new RuleViolation('invalidEmail', { email: input.email });
      let phone = current.phone;
      if (input.phone !== undefined) {
        phone = input.phone?.trim() ? normalizePhone(input.phone) : null;
        if (input.phone?.trim() && !phone)
          throw new RuleViolation('invalidPhone', { phone: input.phone });
      }
      if (current.verificationMethod === 'sms' && !phone)
        throw new RuleViolation('phoneRequiredForSms');

      const people = await this.recipientsOf(tx, envelope.id);
      if (
        current.type === 'signer' &&
        people.some((r) => r.id !== recipientId && r.type === 'signer' && r.email === email)
      ) {
        throw new RuleViolation('duplicateSigner', { email }); // BR-03-05
      }
      if (name === current.name && email === current.email && phone === current.phone)
        return current;

      const tokenVersion = current.tokenVersion + 1;
      const hadLink = current.status !== 'pending';
      const link = hadLink ? this.links.linkFor(recipientId, tokenVersion) : null;
      const now = new Date();
      const [updated] = await tx
        .update(recipients)
        .set({
          name,
          email,
          phone,
          tokenVersion,
          accessTokenHash: link?.tokenHash ?? null,
          // A correction returns the signer to Enviado with a new link (FRD-03 "States").
          ...(hadLink
            ? { status: 'sent' as const, sentAt: now, viewedAt: null, lastReminderAt: null }
            : {}),
        })
        .where(eq(recipients.id, recipientId))
        .returning();
      images = await this.clearProgress(tx, updated);

      await this.audit.record(tx, {
        organizationId: envelope.organizationId,
        envelopeId: envelope.id,
        type: 'recipient.corrected',
        actor: auditActorFor(actor),
        payload: {
          recipientId,
          before: { name: current.name, email: current.email, phone: current.phone },
          after: { name, email, phone },
        },
      });

      const others = people.map((r) => (r.id === recipientId ? updated : r));
      await this.updateDerivedStatus(tx, envelope, others);
      if (link) {
        outbox.push(
          signingRequest(
            'signing_request',
            envelope,
            updated,
            link.url,
            await this.senderName(tx, envelope.senderId),
          ),
        );
        if (email !== current.email) {
          outbox.push({
            kind: 'recipient_corrected_old_address',
            envelopeId: envelope.id,
            envelopeTitle: envelope.title,
            to: { name: current.name, email: current.email },
          });
        }
      }
      return updated;
    });
    if (images.length > 0) {
      await this.storage
        .deleteObjects(images)
        .catch((error) => this.logger.warn(`Could not delete signatures: ${String(error)}`));
    }
    return row;
  }

  /** BR-04-13: consent, filled fields and adopted signatures. Returns the images to delete. */
  private async clearProgress(tx: Transaction, recipient: RecipientRow): Promise<string[]> {
    await tx
      .update(fields)
      .set({ value: null, adoptedSignatureId: null, filledAt: null })
      .where(
        and(
          eq(fields.organizationId, recipient.organizationId),
          eq(fields.recipientId, recipient.id),
        ),
      );
    await tx
      .delete(consents)
      .where(
        and(
          eq(consents.organizationId, recipient.organizationId),
          eq(consents.recipientId, recipient.id),
        ),
      );
    const adopted = await tx
      .delete(adoptedSignatures)
      .where(
        and(
          eq(adoptedSignatures.organizationId, recipient.organizationId),
          eq(adoptedSignatures.recipientId, recipient.id),
        ),
      )
      .returning({ storageKey: adoptedSignatures.storageKey });
    return adopted.map((a) => a.storageKey);
  }

  /** FR-03-054: a later expiry date (YYYY-MM-DD, America/Panama), up to 120 days from today. */
  async extendExpiry(
    actor: Actor,
    envelopeId: string,
    newDate: string,
    now: Date = new Date(),
  ): Promise<EnvelopeRow> {
    return this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'extendExpiry');
      let problem: string | null;
      try {
        problem = validateExpiryExtension(envelope.expiresAt ?? now, newDate, now);
      } catch {
        problem = 'invalidDate';
      }
      if (problem) {
        throw new RuleViolation(
          problem === 'notLater'
            ? 'expiryNotLater'
            : problem === 'tooFar'
              ? 'expiryTooFar'
              : 'invalidDate',
          { max: LIMITS.maxExpiryDays },
        );
      }
      const [row] = await tx
        .update(envelopes)
        .set({ expiresAt: endOfPanamaDay(newDate), lastActivityAt: now })
        .where(eq(envelopes.id, envelopeId))
        .returning();
      await this.audit.record(tx, {
        organizationId: envelope.organizationId,
        envelopeId,
        type: 'envelope.expiry_extended',
        actor: auditActorFor(actor),
        payload: {
          from: envelope.expiresAt?.toISOString() ?? null,
          to: row.expiresAt?.toISOString(),
        },
      });
      return row;
    });
  }

  /**
   * FR-03-055, BR-03-11: voids a pending envelope. Every link stops working and
   * recipients who were notified get the reason (AC-03-11).
   */
  async void(actor: Actor, envelopeId: string, reason: string): Promise<EnvelopeRow> {
    const text = reason.trim();
    if (text.length < LIMITS.voidReasonMinLength || text.length > LIMITS.voidReasonMaxLength) {
      throw new RuleViolation('invalidVoidReason', {
        min: LIMITS.voidReasonMinLength,
        max: LIMITS.voidReasonMaxLength,
      });
    }
    const outbox: Outbox = [];
    const row = await this.inTransaction(outbox, async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'void');
      const now = new Date();
      const [voided] = await tx
        .update(envelopes)
        .set({ status: 'voided', voidedAt: now, voidReason: text, lastActivityAt: now })
        .where(eq(envelopes.id, envelopeId))
        .returning();
      const people = await this.recipientsOf(tx, envelopeId);
      await tx
        .update(recipients)
        .set({ accessTokenHash: null, tokenVersion: sql`${recipients.tokenVersion} + 1` })
        .where(eq(recipients.envelopeId, envelopeId));
      await this.audit.record(tx, {
        organizationId: envelope.organizationId,
        envelopeId,
        type: 'envelope.voided',
        actor: auditActorFor(actor),
        payload: { reason: text },
      });
      for (const r of people.filter((p) => p.sentAt)) {
        outbox.push({
          kind: 'voided',
          envelopeId,
          envelopeTitle: envelope.title,
          reason: text,
          to: { name: r.name, email: r.email },
        });
      }
      return voided;
    });
    return row;
  }

  /**
   * FR-03-056: a new draft with the same documents, recipients and fields, in
   * any status. Files are copied, so deleting either envelope leaves the other intact.
   */
  async duplicate(actor: Actor, envelopeId: string): Promise<EnvelopeRow> {
    const source = await this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'duplicate');
      const [docs, people, placed] = await Promise.all([
        tx
          .select()
          .from(documents)
          .where(eq(documents.envelopeId, envelopeId))
          .orderBy(asc(documents.order)),
        this.recipientsOf(tx, envelopeId),
        tx.select().from(fields).where(eq(fields.envelopeId, envelopeId)),
      ]);
      return {
        envelope,
        docs,
        people,
        placed: signerFieldsOf(placed),
        senderPlaced: senderFieldsOf(placed),
      };
    });

    const docIds = new Map(source.docs.map((d) => [d.id, randomUUID()]));
    const copied: string[] = [];
    try {
      for (const d of source.docs) {
        const target = documentKey(source.envelope.organizationId, docIds.get(d.id) as string);
        await this.storage.copyObject(d.storageKey, target);
        copied.push(target);
      }
      return await this.db.transaction((tx) => this.insertCopy(tx, actor, source, docIds));
    } catch (error) {
      if (copied.length > 0) await this.storage.deleteObjects(copied).catch(() => undefined);
      throw error;
    }
  }

  /* ───────────── helpers ───────────── */

  private async insertCopy(
    tx: Transaction,
    actor: Actor,
    source: {
      envelope: EnvelopeRow;
      docs: DocumentRow[];
      people: RecipientRow[];
      placed: SignerFieldRow[];
      senderPlaced: SenderFieldRow[];
    },
    docIds: Map<string, string>,
  ): Promise<EnvelopeRow> {
    const e = source.envelope;
    const [copy] = await tx
      .insert(envelopes)
      .values({
        organizationId: e.organizationId,
        senderId: actor.kind === 'member' ? actor.userId : e.senderId,
        title: e.title,
        subject: e.subject,
        message: e.message,
        routingEnabled: e.routingEnabled,
        expiryDays: e.expiryDays,
        reminderEnabled: e.reminderEnabled,
        reminderIntervalDays: e.reminderIntervalDays,
        sourceTemplateId: e.sourceTemplateId,
        sourceTemplateName: e.sourceTemplateName,
      })
      .returning();
    if (source.docs.length > 0) {
      await tx.insert(documents).values(
        source.docs.map((d) => {
          const id = docIds.get(d.id) as string;
          return {
            id,
            organizationId: e.organizationId,
            envelopeId: copy.id,
            name: d.name,
            order: d.order,
            storageKey: documentKey(e.organizationId, id),
            sizeBytes: d.sizeBytes,
            pageCount: d.pageCount,
            pages: d.pages,
            originalHash: d.originalHash,
            contentHash: d.contentHash,
            hasExistingSignatures: d.hasExistingSignatures,
            processedAt: d.processedAt,
          };
        }),
      );
    }
    const recipientIds = new Map(source.people.map((r) => [r.id, randomUUID()]));
    if (source.people.length > 0) {
      await tx.insert(recipients).values(
        source.people.map((r) => ({
          id: recipientIds.get(r.id) as string,
          organizationId: e.organizationId,
          envelopeId: copy.id,
          type: r.type,
          name: r.name,
          email: r.email,
          phone: r.phone,
          routingOrder: r.routingOrder,
          verificationMethod: r.verificationMethod,
          colour: r.colour,
        })),
      );
    }
    if (source.placed.length > 0) {
      await tx.insert(fields).values(
        source.placed.map((f) => ({
          organizationId: e.organizationId,
          envelopeId: copy.id,
          documentId: docIds.get(f.documentId) as string,
          recipientId: recipientIds.get(f.recipientId) as string,
          type: f.type,
          page: f.page,
          x: f.x,
          y: f.y,
          width: f.width,
          height: f.height,
          required: f.required,
          label: f.label,
          placeholder: f.placeholder,
          maxLength: f.maxLength,
          style: f.style,
          options: f.options,
        })),
      );
    }
    // Sender fields come with their values, which stay editable in the new draft.
    if (source.senderPlaced.length > 0) {
      await tx.insert(fields).values(
        source.senderPlaced.map((f) => ({
          ...omitFieldMeta(f),
          envelopeId: copy.id,
          documentId: docIds.get(f.documentId) as string,
        })),
      );
    }
    return copy;
  }

  private async checkSendable(tx: Transaction, envelope: EnvelopeRow) {
    const [docs, people, placed] = await Promise.all([
      tx
        .select()
        .from(documents)
        .where(eq(documents.envelopeId, envelope.id))
        .orderBy(asc(documents.order)),
      this.recipientsOf(tx, envelope.id),
      tx
        .select()
        .from(fields)
        .where(eq(fields.envelopeId, envelope.id))
        .orderBy(asc(fields.createdAt)),
    ]);
    // In reading order (document, page, top to bottom), so the trail lists them as the pages do.
    const docOrder = new Map(docs.map((d, i) => [d.id, i]));
    const senderPlaced = senderFieldsOf(placed).sort(
      (a, b) =>
        (docOrder.get(a.documentId) ?? 0) - (docOrder.get(b.documentId) ?? 0) ||
        a.page - b.page ||
        a.y - b.y ||
        a.x - b.x,
    );
    // BR-09-10, BR-09-11: checked as it will print, in every box the value goes to.
    const checks = await checkFieldTexts(
      senderPlaced.map((f) => ({
        text: f.value ? formatSenderValue(rulesOf(f), f.value) : '',
        width: f.width,
        height: f.height,
        multiline: f.multiline,
        style: f.style,
      })),
    );
    const signerPlaced = signerFieldsOf(placed);
    const issues: SendIssue[] = validateForSend({
      documents: docs,
      recipients: people,
      fields: signerPlaced,
      unprintable: await this.unprintableTexts(people, signerPlaced),
      expiryDays: envelope.expiryDays,
      message: envelope.message,
      senderFields: senderPlaced.map((f, i) => ({ ...f, ...checks[i] })),
    });
    if (docs.some((d) => !d.pages || !d.contentHash)) issues.push({ code: 'documentsProcessing' });
    // One entry per key: placements of a key share the value (FR-05-052).
    const senderValues = [
      ...new Map(
        senderPlaced.map((f) => [f.key, { key: f.key, label: f.label, value: f.value }]),
      ).values(),
    ];
    return { issues, docs, senderValues };
  }

  /** BR-09-11: what prints from the envelope itself: names in Nombre, and Lista options. */
  private async unprintableTexts(
    people: readonly RecipientRow[],
    placed: readonly SignerFieldRow[],
  ): Promise<NonNullable<DraftForSend['unprintable']>> {
    const found = [
      ...people
        .filter((p) => placed.some((f) => f.recipientId === p.id && f.type === 'name'))
        .map((p) => ({
          text: p.name,
          of: { what: 'name', recipientId: p.id, nombre: p.name } as const,
        })),
      ...placed
        .filter((f) => f.type === 'dropdown')
        .map((f) => ({
          text: (f.options ?? []).join('\n'),
          of: {
            what: 'option',
            recipientId: f.recipientId,
            campo: f.label ?? translate('field.type.dropdown'),
          } as const,
        })),
    ];
    const characters = await unprintableIn(found.map((t) => t.text));
    return found.map((t, i) => ({ ...t.of, characters: characters[i] }));
  }

  private async updateDerivedStatus(
    tx: Transaction,
    envelope: EnvelopeRow,
    people: readonly RecipientRow[],
  ) {
    const status = deriveEnvelopeStatus(envelope.status, people);
    if (status !== envelope.status) {
      await tx.update(envelopes).set({ status }).where(eq(envelopes.id, envelope.id));
    }
    await tx
      .update(envelopes)
      .set({ lastActivityAt: sql`now()` })
      .where(eq(envelopes.id, envelope.id));
  }

  private recipientsOf(tx: Transaction, envelopeId: string): Promise<RecipientRow[]> {
    return tx
      .select()
      .from(recipients)
      .where(eq(recipients.envelopeId, envelopeId))
      .orderBy(asc(recipients.routingOrder), asc(recipients.createdAt), asc(recipients.id));
  }

  private async recipientInTenant(
    tx: Transaction,
    actor: Actor,
    id: string,
  ): Promise<RecipientRow> {
    if (!isUuid(id)) throw new NotFoundException();
    const [row] = await tx
      .select()
      .from(recipients)
      .where(and(eq(recipients.organizationId, actor.organizationId), eq(recipients.id, id)));
    if (!row) throw new NotFoundException();
    return row;
  }

  private async senderName(tx: Transaction, senderId: string): Promise<string> {
    const [sender] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, senderId));
    return sender?.name ?? '';
  }

  /** Runs `work` in a transaction that also queues the notifications it collected (FR-07-001). */
  private inTransaction<T>(
    outbox: EnvelopeNotification[],
    work: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction(queueingNotifications(this.notifier, outbox, work));
  }
}

/** A field row's columns for a copy in another envelope: new id, timestamps and signing state. */
function omitFieldMeta(f: SenderFieldRow) {
  const {
    id: _id,
    createdAt: _c,
    updatedAt: _u,
    filledAt: _f,
    adoptedSignatureId: _a,
    ...rest
  } = f;
  return rest;
}
