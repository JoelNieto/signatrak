import { Inject, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  documents,
  envelopes,
  fields,
  recipients,
  users,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type NewFieldRow,
  type RecipientRow,
  type SenderFieldRow,
  type SignerFieldRow,
  type Transaction,
  senderFieldsOf,
} from '@signatrak/server/db';
import {
  DATABASE,
  RuleViolation,
  SERVER_ENV,
  smsAvailable,
  StorageService,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import {
  isUuid,
  LIMITS,
  metadataProblem,
  nextSignerColour,
  normalizeDropdownOptions,
  normalizeEmail,
  normalizePhone,
  validateFieldPlacement,
  validateSenderValue,
  type FieldStyle,
  type FieldType,
  type RecipientType,
  type VerificationMethod,
} from '@signatrak/shared/domain';
import { lockEnvelopeFor, touchEnvelope } from './envelope-access';
import {
  assertSignerFieldType,
  checkedStyle,
  inRequestOrder,
  placementValues,
  planSenderFields,
  readSenderValues,
  settingsColumns,
  type SenderFieldInput,
  type SenderValueInput,
} from './sender-fields';

export interface UpdateEnvelopeInput {
  title?: string;
  /** Empty or null means the default "Por favor firme: {título}" (FR-03-030). */
  subject?: string | null;
  message?: string | null;
  expiryDays?: number;
  reminderEnabled?: boolean;
  reminderIntervalDays?: number;
  /** FRD-08: the integrator's string pairs; replaces the whole map. */
  metadata?: Record<string, string>;
}

export interface RecipientInput {
  type: RecipientType;
  name: string;
  email: string;
  phone?: string | null;
  routingOrder?: number;
  verificationMethod?: VerificationMethod;
  /** BR-03-05: the sender confirmed the same person is both Firmante and Copia. */
  confirmSignerAndCopy?: boolean;
}

export type RecipientPatch = Partial<RecipientInput>;

export interface FieldInput {
  /** Present to update an existing field of this envelope; absent to create one. */
  id?: string;
  documentId: string;
  recipientId: string;
  type: FieldType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  required?: boolean;
  label?: string | null;
  placeholder?: string | null;
  maxLength?: number | null;
  /** FRD-09; null or absent: the default style. */
  style?: Partial<FieldStyle> | null;
  /** Lista: 2 to 20 options (FR-03-023). */
  options?: string[] | null;
}

const blankToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

/**
 * Editing a draft envelope (FRD-03 steps Documentos, Destinatarios, Campos and
 * the settings of Revisar y enviar). Every method locks the envelope and refuses
 * anything but a draft (BR-03-07). Draft edits are not audited (FRD-03 "Audit
 * events"): the trail starts at send.
 */
@Injectable()
export class DraftEditorService {
  private readonly logger = new Logger(DraftEditorService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
    @Inject(SERVER_ENV)
    private readonly env: Pick<
      ServerEnv,
      'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM'
    >,
  ) {}

  /** FR-07-041: SMS verification can be chosen only when an SMS provider is configured. */
  private checkSmsChoice(method: VerificationMethod | undefined): void {
    if (method === 'sms' && !smsAvailable(this.env)) throw new RuleViolation('smsUnavailable');
  }

  /* ───────────── Envelope settings ───────────── */

  async updateEnvelope(
    actor: Actor,
    envelopeId: string,
    input: UpdateEnvelopeInput,
  ): Promise<EnvelopeRow> {
    const patch: Partial<EnvelopeRow> = {};
    if (input.title !== undefined) {
      const title = input.title.trim();
      if (!title) throw new RuleViolation('titleRequired');
      if (title.length > LIMITS.maxTitleLength) {
        throw new RuleViolation('titleTooLong', { max: LIMITS.maxTitleLength });
      }
      patch.title = title; // FR-03-007
    }
    if (input.subject !== undefined) {
      const subject = blankToNull(input.subject);
      if (subject && subject.length > LIMITS.maxSubjectLength) {
        throw new RuleViolation('subjectTooLong', { max: LIMITS.maxSubjectLength });
      }
      patch.subject = subject;
    }
    if (input.message !== undefined) {
      const message = blankToNull(input.message);
      if (message && message.length > LIMITS.maxMessageLength) {
        throw new RuleViolation('messageTooLong', { max: LIMITS.maxMessageLength }); // FR-03-030
      }
      patch.message = message;
    }
    if (input.expiryDays !== undefined) {
      if (
        !Number.isInteger(input.expiryDays) ||
        input.expiryDays < LIMITS.minExpiryDays ||
        input.expiryDays > LIMITS.maxExpiryDays
      ) {
        throw new RuleViolation('invalidExpiry', {
          min: LIMITS.minExpiryDays,
          max: LIMITS.maxExpiryDays,
        }); // FR-03-031
      }
      patch.expiryDays = input.expiryDays;
    }
    if (input.reminderEnabled !== undefined) patch.reminderEnabled = input.reminderEnabled;
    if (input.reminderIntervalDays !== undefined) {
      if (
        !Number.isInteger(input.reminderIntervalDays) ||
        input.reminderIntervalDays < LIMITS.minReminderIntervalDays ||
        input.reminderIntervalDays > LIMITS.maxReminderIntervalDays
      ) {
        throw new RuleViolation('invalidReminderInterval', {
          min: LIMITS.minReminderIntervalDays,
          max: LIMITS.maxReminderIntervalDays,
        }); // FR-03-032
      }
      patch.reminderIntervalDays = input.reminderIntervalDays;
    }
    if (input.metadata !== undefined) {
      const problem = metadataProblem(input.metadata);
      if (problem) throw new RuleViolation(problem);
      patch.metadata = { ...input.metadata };
    }

    return this.db.transaction(async (tx) => {
      await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      if (Object.keys(patch).length > 0) {
        await tx.update(envelopes).set(patch).where(eq(envelopes.id, envelopeId));
      }
      return touchEnvelope(tx, envelopeId);
    });
  }

  /**
   * FR-03-013: routing is off by default. Turning it on numbers recipients in
   * the order they were added, unless the sender already set distinct numbers.
   */
  async setRoutingEnabled(
    actor: Actor,
    envelopeId: string,
    enabled: boolean,
  ): Promise<EnvelopeRow> {
    return this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      if (enabled && !envelope.routingEnabled) {
        const list = await this.recipientsOf(tx, envelopeId);
        if (new Set(list.map((r) => r.routingOrder)).size <= 1) {
          for (const [i, r] of list.entries()) {
            await tx
              .update(recipients)
              .set({ routingOrder: i + 1 })
              .where(eq(recipients.id, r.id));
          }
        }
      }
      await tx
        .update(envelopes)
        .set({ routingEnabled: enabled })
        .where(eq(envelopes.id, envelopeId));
      return touchEnvelope(tx, envelopeId);
    });
  }

  /** FR-03-057: drafts can be deleted, with their files; sent envelopes cannot. */
  async deleteDraft(actor: Actor, envelopeId: string): Promise<void> {
    const keys = await this.db.transaction(async (tx) => {
      await lockEnvelopeFor(tx, actor, envelopeId, 'delete');
      const docs = await tx
        .select({ storageKey: documents.storageKey })
        .from(documents)
        .where(eq(documents.envelopeId, envelopeId));
      await tx.delete(envelopes).where(eq(envelopes.id, envelopeId));
      return docs.map((d) => d.storageKey);
    });
    await this.deleteFilesQuietly(keys);
  }

  /* ───────────── Documents (FR-03-006) ───────────── */

  async reorderDocuments(
    actor: Actor,
    envelopeId: string,
    documentIds: readonly string[],
  ): Promise<DocumentRow[]> {
    return this.db.transaction(async (tx) => {
      await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      const current = await this.documentsOf(tx, envelopeId);
      const same =
        documentIds.length === current.length &&
        new Set(documentIds).size === documentIds.length &&
        current.every((d) => documentIds.includes(d.id));
      if (!same) throw new RuleViolation('documentOrderMismatch');
      for (const [i, id] of documentIds.entries()) {
        await tx
          .update(documents)
          .set({ order: i + 1 })
          .where(eq(documents.id, id));
      }
      await touchEnvelope(tx, envelopeId);
      return this.documentsOf(tx, envelopeId);
    });
  }

  async renameDocument(actor: Actor, documentId: string, name: string): Promise<DocumentRow> {
    const trimmed = name.trim();
    if (!trimmed) throw new RuleViolation('documentNameRequired');
    if (trimmed.length > LIMITS.maxDocumentNameLength) {
      throw new RuleViolation('documentNameTooLong', { max: LIMITS.maxDocumentNameLength });
    }
    return this.db.transaction(async (tx) => {
      const doc = await this.documentInTenant(tx, actor, documentId);
      await lockEnvelopeFor(tx, actor, doc.envelopeId, 'edit');
      const [row] = await tx
        .update(documents)
        .set({ name: trimmed })
        .where(eq(documents.id, documentId))
        .returning();
      await touchEnvelope(tx, doc.envelopeId);
      return row;
    });
  }

  /** Removing a document removes its fields (FR-03-006, by FK cascade) and closes the gap in the order. */
  async removeDocument(actor: Actor, documentId: string): Promise<EnvelopeRow> {
    const { envelope, storageKey } = await this.db.transaction(async (tx) => {
      const doc = await this.documentInTenant(tx, actor, documentId);
      await lockEnvelopeFor(tx, actor, doc.envelopeId, 'edit');
      await tx.delete(documents).where(eq(documents.id, documentId));
      const rest = await this.documentsOf(tx, doc.envelopeId);
      for (const [i, d] of rest.entries()) {
        if (d.order !== i + 1) {
          await tx
            .update(documents)
            .set({ order: i + 1 })
            .where(eq(documents.id, d.id));
        }
      }
      return { envelope: await touchEnvelope(tx, doc.envelopeId), storageKey: doc.storageKey };
    });
    await this.deleteFilesQuietly([storageKey]);
    return envelope;
  }

  /* ───────────── Recipients (FR-03-010..015, BR-03-05/06) ───────────── */

  async addRecipient(
    actor: Actor,
    envelopeId: string,
    input: RecipientInput,
  ): Promise<RecipientRow> {
    this.checkSmsChoice(input.verificationMethod);
    const clean = normalizeRecipient(input);
    return this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      const existing = await this.recipientsOf(tx, envelopeId);
      if (existing.length >= LIMITS.maxRecipientsPerEnvelope) {
        throw new RuleViolation('tooManyRecipients', { max: LIMITS.maxRecipientsPerEnvelope });
      }
      checkDuplicates(clean, existing, input.confirmSignerAndCopy ?? false);

      const routingOrder =
        clean.routingOrder ??
        (envelope.routingEnabled ? Math.max(0, ...existing.map((r) => r.routingOrder)) + 1 : 1);
      const [row] = await tx
        .insert(recipients)
        .values({
          organizationId: envelope.organizationId,
          envelopeId,
          ...clean,
          routingOrder,
          colour: clean.type === 'signer' ? nextSignerColour(existing.map((r) => r.colour)) : null,
        })
        .returning();
      await touchEnvelope(tx, envelopeId);
      return row;
    });
  }

  /** FR-03-011 "Firmo yo también": the sender as a signer, with their profile data. */
  async addSelfAsSigner(actor: Actor, envelopeId: string): Promise<RecipientRow> {
    if (actor.kind !== 'member') throw new RuleViolation('selfSignerRequiresMember');
    const [me] = await this.db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!me) throw new NotFoundException();
    return this.addRecipient(actor, envelopeId, { type: 'signer', name: me.name, email: me.email });
  }

  async updateRecipient(
    actor: Actor,
    recipientId: string,
    patch: RecipientPatch,
  ): Promise<RecipientRow> {
    this.checkSmsChoice(patch.verificationMethod ?? undefined);
    return this.db.transaction(async (tx) => {
      const current = await this.recipientInTenant(tx, actor, recipientId);
      await lockEnvelopeFor(tx, actor, current.envelopeId, 'edit');
      const clean = normalizeRecipient({
        type: patch.type ?? current.type,
        name: patch.name ?? current.name,
        email: patch.email ?? current.email,
        phone: patch.phone !== undefined ? patch.phone : current.phone,
        routingOrder: patch.routingOrder ?? current.routingOrder,
        verificationMethod: patch.verificationMethod ?? current.verificationMethod,
      });
      const others = (await this.recipientsOf(tx, current.envelopeId)).filter(
        (r) => r.id !== recipientId,
      );
      checkDuplicates(clean, others, patch.confirmSignerAndCopy ?? false);

      let colour = current.colour;
      if (clean.type === 'cc') {
        // FR-03-015: Copia recipients never get fields.
        await tx.delete(fields).where(eq(fields.recipientId, recipientId));
        colour = null;
      } else if (!colour) {
        colour = nextSignerColour(others.map((r) => r.colour));
      }
      const [row] = await tx
        .update(recipients)
        .set({ ...clean, routingOrder: clean.routingOrder ?? current.routingOrder, colour })
        .where(eq(recipients.id, recipientId))
        .returning();
      await touchEnvelope(tx, current.envelopeId);
      return row;
    });
  }

  /** Removing a recipient removes their fields (FK cascade). */
  async removeRecipient(actor: Actor, recipientId: string): Promise<EnvelopeRow> {
    return this.db.transaction(async (tx) => {
      const current = await this.recipientInTenant(tx, actor, recipientId);
      await lockEnvelopeFor(tx, actor, current.envelopeId, 'edit');
      await tx.delete(recipients).where(eq(recipients.id, recipientId));
      return touchEnvelope(tx, current.envelopeId);
    });
  }

  /* ───────────── Fields (FR-03-020..026) ───────────── */

  /**
   * Batch save from the editor. Fields with an id update that field; fields
   * without one are created. Returns the saved rows in input order.
   */
  async upsertFields(
    actor: Actor,
    envelopeId: string,
    input: readonly FieldInput[],
  ): Promise<SignerFieldRow[]> {
    if (input.length > LIMITS.maxFieldsPerRequest) {
      throw new RuleViolation('tooManyFieldsInRequest', { max: LIMITS.maxFieldsPerRequest });
    }
    return this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      if (input.length === 0) return [];
      const [docs, people, existing] = await Promise.all([
        this.documentsOf(tx, envelopeId),
        this.recipientsOf(tx, envelopeId),
        tx
          .select({ id: fields.id, filledBy: fields.filledBy })
          .from(fields)
          .where(eq(fields.envelopeId, envelopeId)),
      ]);
      const existingIds = new Set(existing.filter((f) => f.filledBy === 'signer').map((f) => f.id));
      const newCount = input.filter((f) => !f.id).length;
      if (existing.length + newCount > LIMITS.maxFieldsPerEnvelope) {
        throw new RuleViolation('tooManyFields', { max: LIMITS.maxFieldsPerEnvelope });
      }

      const values = input.map((f, index): NewFieldRow => {
        if (f.id !== undefined && !(isUuid(f.id) && existingIds.has(f.id))) {
          throw new RuleViolation('unknownField', { index });
        }
        const doc = docs.find((d) => d.id === f.documentId);
        if (!doc) throw new RuleViolation('unknownDocument', { index });
        if (!doc.pages) throw new RuleViolation('documentNotReady', { index });
        assertSignerFieldType(f.type, index);
        const recipient = people.find((r) => r.id === f.recipientId);
        if (!recipient) throw new RuleViolation('unknownRecipient', { index });
        // FR-03-015 / FR-03-021: every field belongs to one Firmante; Copia never gets fields.
        if (recipient.type !== 'signer') throw new RuleViolation('fieldForCopy', { index });

        const label = blankToNull(f.label);
        const placeholder = f.type === 'text' ? blankToNull(f.placeholder) : null;
        if (
          (label?.length ?? 0) > LIMITS.maxFieldLabelLength ||
          (placeholder?.length ?? 0) > LIMITS.maxFieldLabelLength
        ) {
          throw new RuleViolation('fieldLabelTooLong', { index, max: LIMITS.maxFieldLabelLength });
        }
        const maxLength = f.type === 'text' ? (f.maxLength ?? null) : null;
        // FR-03-023: a Lista holds 2 to 20 different options; other types hold none.
        const options = f.type === 'dropdown' ? normalizeDropdownOptions(f.options) : null;
        if (f.type === 'dropdown' && !options) {
          throw new RuleViolation('invalidField', { index, issues: ['invalidOptions'] });
        }
        const issues = validateFieldPlacement({ ...f, label, maxLength }, doc.pages);
        if (issues.length > 0) throw new RuleViolation('invalidField', { index, issues });

        return {
          ...(f.id ? { id: f.id } : {}),
          organizationId: envelope.organizationId,
          envelopeId,
          documentId: f.documentId,
          recipientId: f.recipientId,
          type: f.type,
          page: f.page,
          x: f.x,
          y: f.y,
          width: f.width,
          height: f.height,
          // FR-03-024: Nombre and Fecha de firma fill themselves, so they are always required.
          required: f.type === 'name' || f.type === 'date_signed' ? true : (f.required ?? true),
          label,
          placeholder,
          maxLength,
          style: checkedStyle(f.type, f.style, index),
          options,
        };
      });

      const saved = await tx
        .insert(fields)
        .values(values)
        .onConflictDoUpdate({
          target: fields.id,
          set: {
            documentId: sql`excluded.document_id`,
            recipientId: sql`excluded.recipient_id`,
            type: sql`excluded.type`,
            page: sql`excluded.page`,
            x: sql`excluded.x`,
            y: sql`excluded.y`,
            width: sql`excluded.width`,
            height: sql`excluded.height`,
            required: sql`excluded.required`,
            label: sql`excluded.label`,
            placeholder: sql`excluded.placeholder`,
            maxLength: sql`excluded.max_length`,
            style: sql`excluded.style`,
            options: sql`excluded.options`,
            updatedAt: sql`now()`,
          },
          // Only ever touch this envelope's fields, whatever id was sent.
          setWhere: and(eq(fields.envelopeId, envelopeId), eq(fields.filledBy, 'signer')),
        })
        .returning();
      await touchEnvelope(tx, envelopeId);
      return saved as SignerFieldRow[];
    });
  }

  /**
   * FR-05-054, FR-05-055: places sender fields on a draft. A placement with an
   * existing key shows that value again; a new key starts from its default.
   * The settings sent for a key apply to all its placements (BR-05-10), and a
   * value they no longer allow is cleared. Returns every sender field.
   */
  async upsertSenderFields(
    actor: Actor,
    envelopeId: string,
    input: readonly SenderFieldInput[],
  ): Promise<SenderFieldRow[]> {
    return this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      if (input.length === 0) return [];
      const [docs, existing] = await Promise.all([
        this.documentsOf(tx, envelopeId),
        tx
          .select({
            id: fields.id,
            filledBy: fields.filledBy,
            key: fields.key,
            value: fields.value,
          })
          .from(fields)
          .where(eq(fields.envelopeId, envelopeId)),
      ]);
      const plan = planSenderFields(input, docs, existing);
      const current = new Map<string, string>();
      for (const f of existing) {
        if (f.filledBy === 'sender' && f.key && f.value != null && !current.has(f.key)) {
          current.set(f.key, f.value);
        }
      }
      await tx
        .insert(fields)
        .values(
          placementValues(plan).map((p) => ({
            ...p,
            organizationId: envelope.organizationId,
            envelopeId,
            filledBy: 'sender' as const,
            recipientId: null,
          })),
        )
        .onConflictDoUpdate({
          target: fields.id,
          set: {
            documentId: sql`excluded.document_id`,
            key: sql`excluded.key`,
            page: sql`excluded.page`,
            x: sql`excluded.x`,
            y: sql`excluded.y`,
            width: sql`excluded.width`,
            height: sql`excluded.height`,
            // FRD-09 D6: the style belongs to each placement, not to the key.
            style: sql`excluded.style`,
            updatedAt: sql`now()`,
          },
          setWhere: and(eq(fields.envelopeId, envelopeId), eq(fields.filledBy, 'sender')),
        });
      for (const [key, settings] of plan.settings) {
        // BR-05-11: keep the value only while the key's settings still allow it.
        const kept = validateSenderValue(settings, current.get(key) ?? settings.defaultValue);
        await tx
          .update(fields)
          .set({
            ...settingsColumns(settings),
            value: kept.ok ? kept.value : null,
            updatedAt: sql`now()`,
          })
          .where(
            and(
              eq(fields.envelopeId, envelopeId),
              eq(fields.filledBy, 'sender'),
              eq(fields.key, key),
            ),
          );
      }
      await touchEnvelope(tx, envelopeId);
      return inRequestOrder(plan, await this.senderFieldsOf(tx, envelopeId));
    });
  }

  /**
   * FR-05-054: the sender's values on a draft, by key. Every placement of a key
   * takes the value; blank clears it. An unknown key or invalid value refuses
   * the whole request (BR-05-11).
   */
  async setSenderFieldValues(
    actor: Actor,
    envelopeId: string,
    values: readonly SenderValueInput[],
  ): Promise<SenderFieldRow[]> {
    return this.db.transaction(async (tx) => {
      await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      const rows = await this.senderFieldsOf(tx, envelopeId);
      const checked = readSenderValues(values, rows);
      for (const [key, value] of checked) {
        await tx
          .update(fields)
          .set({ value, updatedAt: sql`now()` })
          .where(
            and(
              eq(fields.envelopeId, envelopeId),
              eq(fields.filledBy, 'sender'),
              eq(fields.key, key),
            ),
          );
      }
      await touchEnvelope(tx, envelopeId);
      return this.senderFieldsOf(tx, envelopeId);
    });
  }

  async deleteFields(
    actor: Actor,
    envelopeId: string,
    fieldIds: readonly string[],
  ): Promise<number> {
    const ids = fieldIds.filter(isUuid);
    return this.db.transaction(async (tx) => {
      await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      if (ids.length === 0) return 0;
      const deleted = await tx
        .delete(fields)
        .where(and(eq(fields.envelopeId, envelopeId), inArray(fields.id, ids)))
        .returning({ id: fields.id });
      await touchEnvelope(tx, envelopeId);
      return deleted.length;
    });
  }

  /* ───────────── helpers ───────────── */

  private async senderFieldsOf(tx: Transaction, envelopeId: string): Promise<SenderFieldRow[]> {
    const rows = await tx
      .select()
      .from(fields)
      .where(and(eq(fields.envelopeId, envelopeId), eq(fields.filledBy, 'sender')))
      .orderBy(asc(fields.createdAt), asc(fields.id));
    return senderFieldsOf(rows);
  }

  private documentsOf(tx: Transaction, envelopeId: string): Promise<DocumentRow[]> {
    return tx
      .select()
      .from(documents)
      .where(eq(documents.envelopeId, envelopeId))
      .orderBy(asc(documents.order), asc(documents.createdAt));
  }

  private recipientsOf(tx: Transaction, envelopeId: string): Promise<RecipientRow[]> {
    return tx
      .select()
      .from(recipients)
      .where(eq(recipients.envelopeId, envelopeId))
      .orderBy(asc(recipients.createdAt), asc(recipients.id));
  }

  /** Tenant-scoped lookup (XR-03); visibility and draft state are checked by lockEnvelopeFor. */
  private async documentInTenant(tx: Transaction, actor: Actor, id: string): Promise<DocumentRow> {
    if (!isUuid(id)) throw new NotFoundException();
    const [row] = await tx
      .select()
      .from(documents)
      .where(and(eq(documents.organizationId, actor.organizationId), eq(documents.id, id)));
    if (!row) throw new NotFoundException();
    return row;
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

  /** Orphaned objects are harmless (keys are unguessable and tenant-prefixed), so failures only log. */
  private async deleteFilesQuietly(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.storage.deleteObjects(keys);
    } catch (error) {
      this.logger.warn(`Could not delete ${keys.length} object(s): ${String(error)}`);
    }
  }
}

export interface CleanRecipient {
  type: RecipientType;
  name: string;
  email: string;
  phone: string | null;
  routingOrder?: number;
  verificationMethod: VerificationMethod;
}

/** BR-03-06, FR-03-010, FR-03-014. Also used when a template fills its roles (FR-05-031). */
export function normalizeRecipient(input: RecipientInput): CleanRecipient {
  const name = input.name.trim();
  if (!name) throw new RuleViolation('recipientNameRequired');
  if (name.length > LIMITS.maxNameLength) {
    throw new RuleViolation('recipientNameTooLong', { max: LIMITS.maxNameLength });
  }
  const email = normalizeEmail(input.email);
  if (!email) throw new RuleViolation('invalidEmail', { email: input.email });

  let phone: string | null = null;
  if (input.phone?.trim()) {
    phone = normalizePhone(input.phone);
    if (!phone) throw new RuleViolation('invalidPhone', { phone: input.phone });
  }

  // Copia recipients do not sign, so they need no verification (FR-03-015).
  const verificationMethod =
    input.type === 'signer' ? (input.verificationMethod ?? 'email') : 'email';
  if (verificationMethod === 'sms' && !phone) throw new RuleViolation('phoneRequiredForSms');

  if (
    input.routingOrder !== undefined &&
    (!Number.isInteger(input.routingOrder) ||
      input.routingOrder < 1 ||
      input.routingOrder > LIMITS.maxRecipientsPerEnvelope)
  ) {
    throw new RuleViolation('invalidRoutingOrder', { max: LIMITS.maxRecipientsPerEnvelope });
  }
  return {
    type: input.type,
    name,
    email,
    phone,
    routingOrder: input.routingOrder,
    verificationMethod,
  };
}

/** BR-03-05: no repeated Firmante email; Firmante and Copia together only when confirmed. */
export function checkDuplicates(
  candidate: CleanRecipient,
  others: readonly Pick<RecipientRow, 'type' | 'email'>[],
  confirmedSignerAndCopy: boolean,
): void {
  const same = others.filter((r) => r.email === candidate.email);
  if (same.some((r) => r.type === candidate.type)) {
    throw new RuleViolation(candidate.type === 'signer' ? 'duplicateSigner' : 'duplicateCopy', {
      email: candidate.email,
    });
  }
  if (same.length > 0 && !confirmedSignerAndCopy) {
    throw new RuleViolation('confirmSignerAndCopy', { email: candidate.email });
  }
}
