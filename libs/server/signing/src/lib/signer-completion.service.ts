import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import {
  consents,
  documents,
  envelopes,
  fields,
  notifyEnvelopeUpdated,
  recipients,
  users,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type RecipientRow,
  type Transaction,
} from '@signatrak/server/db';
import {
  DATABASE,
  Notifier,
  RoutingTurns,
  RuleViolation,
  SealingQueue,
  StateConflict,
  StorageService,
  type EnvelopeNotification,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import {
  deriveEnvelopeStatus,
  formatSigningDate,
  isValidDeclineReason,
  LIMITS,
  signerProgress,
} from '@signatrak/shared/domain';
import {
  SignerAccess,
  signerAuditActor,
  type SignerLink,
  type SignerRequest,
  type VerifiedSigner,
} from './signer-access';
import { SignerSessionRequired } from './signing-errors';

/** What the completion screen shows (FR-04-044). */
export interface FinishResult {
  /** Every signer has signed: the envelope is Firmado and goes to sealing. */
  envelopeCompleted: boolean;
  /** The sealed copy can be downloaded now (FRD-06). */
  sealed: boolean;
}

/** Sealing artifacts are downloaded as "<title> (firmado).pdf". */
function sealedFileName(title: string): string {
  return `${title.replace(/[\\/:*?"<>|]/g, '').trim() || 'documento'} (firmado).pdf`;
}

/**
 * Finishing and declining (FR-04-040..044). Each commits the signer's state,
 * the envelope's derived status, routing hand-off and audit events together
 * (XR-05); notifications and sealing follow the commit.
 */
@Injectable()
export class SignerCompletionService {
  private readonly logger = new Logger(SignerCompletionService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly access: SignerAccess,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifier: Notifier,
    private readonly routing: RoutingTurns,
    private readonly sealing: SealingQueue,
  ) {}

  /**
   * FR-04-040: "Finalizar firma" is the act of signing. FR-04-041: idempotent, a
   * double tap or a retried request signs once (AC-04-08). BR-04-07: each
   * document must still match its hash at send (AC-04-14). FR-04-042: hands
   * routing to the next group or completes the envelope (AC-04-09, AC-04-10).
   */
  async finish(request: SignerRequest, now: Date = new Date()): Promise<FinishResult> {
    // A repeated tap returns the first outcome (FR-04-041). BR-04-07 is checked
    // before the signing transaction: reading every file can be slow.
    const pre = await this.db.transaction(async (tx) => {
      const link = await this.access.find(tx, request.token, true);
      const replayed = link ? await this.replayOf(tx, link, request, now) : null;
      if (replayed) return { replayed, docs: [] as DocumentRow[] };
      const signer = await this.access.verified(tx, request, now);
      return { replayed: null, docs: await this.documentsOf(tx, signer.envelope) };
    });
    if (pre.replayed) return pre.replayed;
    const docs = pre.docs;
    await this.assertDocumentsUnchanged(docs);

    const outbox: EnvelopeNotification[] = [];
    const result = await this.db.transaction(async (tx) => {
      // Locks the recipient and envelope rows: a second tap waits here, and two
      // signers finishing at once are serialized so the last one completes it.
      const locked = await this.access.find(tx, request.token, true);
      if (locked && locked.recipient.status === 'signed') {
        const replayed = await this.replayOf(tx, locked, request, now);
        if (replayed) return { ...replayed, envelope: locked.envelope };
      }
      const signer = await this.access.verified(tx, request, now);
      const { recipient, envelope } = signer;
      await this.requireConsent(tx, signer);

      const own = await this.ownFields(tx, signer);
      const order = new Map(docs.map((d) => [d.id, d.order]));
      const progress = signerProgress(
        own.map((f) => ({
          ...f,
          documentOrder: order.get(f.documentId) ?? 0,
        })),
      );
      if (!progress.canFinish) {
        throw new RuleViolation('fieldsIncomplete', { next: progress.next });
      }

      // FR-04-034, BR-04-12: Nombre and Fecha de firma are filled at signing.
      const dateSigned = formatSigningDate(now);
      for (const f of own) {
        if (f.type === 'name' || f.type === 'date_signed') {
          await tx
            .update(fields)
            .set({ value: f.type === 'name' ? recipient.name : dateSigned, filledAt: now })
            .where(eq(fields.id, f.id));
        }
      }

      const [signed] = await tx
        .update(recipients)
        .set({ status: 'signed', signedAt: now })
        .where(eq(recipients.id, recipient.id))
        .returning();
      await this.audit.record(tx, {
        organizationId: recipient.organizationId,
        envelopeId: envelope.id,
        type: 'recipient.signed',
        actor: signerAuditActor(recipient),
        ip: request.ip,
        userAgent: request.userAgent,
        payload: {
          recipientId: recipient.id,
          dateSigned,
          documents: docs.map((d) => ({ id: d.id, sha256: d.hashAtSend })),
          fields: own.filter((f) => f.filledAt || f.type === 'name' || f.type === 'date_signed')
            .length,
        },
      });

      const people = await this.recipientsOf(tx, envelope.id);
      const status = deriveEnvelopeStatus(envelope.status, people);
      const completed = status === 'completed';
      const [updated] = await tx
        .update(envelopes)
        .set({ status, lastActivityAt: now, ...(completed ? { completedAt: now } : {}) })
        .where(eq(envelopes.id, envelope.id))
        .returning();

      if (completed) {
        await this.audit.record(tx, {
          organizationId: envelope.organizationId,
          envelopeId: envelope.id,
          type: 'envelope.completed',
          actor: { kind: 'system' },
          payload: { completedAt: now.toISOString(), signers: people.length },
        });
      } else {
        // FR-04-042, AC-04-09: the next routing group is notified.
        await this.routing.startTurn(tx, updated, people, outbox);
      }

      const sender = await this.sender(tx, envelope);
      if (sender) {
        outbox.push({
          kind: 'recipient_signed',
          envelopeId: envelope.id,
          envelopeTitle: envelope.title,
          signerName: signed.name,
          to: sender,
        });
      }
      await notifyEnvelopeUpdated(tx, {
        organizationId: envelope.organizationId,
        envelopeId: envelope.id,
      });
      return { envelopeCompleted: completed, sealed: false, envelope };
    });

    await this.dispatch(outbox);
    if (result.envelopeCompleted) {
      await this.sealing
        .enqueue({ organizationId: result.envelope.organizationId, envelopeId: result.envelope.id })
        .catch((error) => this.logger.error(`Sealing hand-off failed: ${String(error)}`));
    }
    return { envelopeCompleted: result.envelopeCompleted, sealed: result.sealed };
  }

  /**
   * FR-04-043: declines the envelope for everyone with a reason (BR-04-10). The
   * signer's filled values are discarded; the sender and every recipient who
   * was already notified are told (AC-04-11).
   */
  async decline(
    request: SignerRequest,
    reason: string,
    now: Date = new Date(),
  ): Promise<{ declined: true }> {
    const text = reason.trim();
    if (!isValidDeclineReason(text)) {
      throw new RuleViolation('invalidDeclineReason', {
        min: LIMITS.declineReasonMinLength,
        max: LIMITS.declineReasonMaxLength,
      });
    }
    const outbox: EnvelopeNotification[] = [];
    await this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      const { recipient, envelope } = signer;
      await tx
        .update(fields)
        .set({ value: null, adoptedSignatureId: null, filledAt: null })
        .where(
          and(
            eq(fields.organizationId, recipient.organizationId),
            eq(fields.envelopeId, envelope.id),
            eq(fields.recipientId, recipient.id),
          ),
        );
      await tx
        .update(recipients)
        .set({ status: 'declined', declinedAt: now, declineReason: text })
        .where(eq(recipients.id, recipient.id));
      const people = await this.recipientsOf(tx, envelope.id);
      await tx
        .update(envelopes)
        .set({ status: deriveEnvelopeStatus(envelope.status, people), lastActivityAt: now })
        .where(eq(envelopes.id, envelope.id));
      await this.audit.record(tx, {
        organizationId: recipient.organizationId,
        envelopeId: envelope.id,
        type: 'recipient.declined',
        actor: signerAuditActor(recipient),
        ip: request.ip,
        userAgent: request.userAgent,
        payload: { recipientId: recipient.id, reason: text },
      });

      const base = {
        kind: 'recipient_declined' as const,
        envelopeId: envelope.id,
        envelopeTitle: envelope.title,
        signerName: recipient.name,
        reason: text,
      };
      const sender = await this.sender(tx, envelope);
      if (sender) outbox.push({ ...base, to: sender, audience: 'sender' });
      for (const r of people) {
        if (r.id !== recipient.id && r.sentAt) {
          outbox.push({ ...base, to: { name: r.name, email: r.email }, audience: 'recipient' });
        }
      }
      await notifyEnvelopeUpdated(tx, {
        organizationId: envelope.organizationId,
        envelopeId: envelope.id,
      });
    });
    await this.dispatch(outbox);
    return { declined: true };
  }

  /**
   * FR-04-044: the sealed PDF once sealing is done (FRD-06), for as long as the
   * envelope is kept, with a new code each time (decision on download).
   */
  async downloadUrl(request: SignerRequest, now: Date = new Date()): Promise<string> {
    const { artifact, envelope } = await this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now, { allowSealedCopy: true });
      const artifact = await this.access.sealedCopy(tx, signer);
      if (!artifact) throw new StateConflict('notSealed');
      await this.audit.record(tx, {
        organizationId: signer.recipient.organizationId,
        envelopeId: signer.envelope.id,
        type: 'document.downloaded',
        actor: signerAuditActor(signer.recipient),
        ip: request.ip,
        userAgent: request.userAgent,
        payload: { kind: 'sealed', part: 'documents' },
      });
      return { artifact, envelope: signer.envelope };
    });
    return this.storage.presignDownload(
      artifact.sealedPdfStorageKey,
      sealedFileName(envelope.title),
    );
  }

  /* ───────────── helpers ───────────── */

  /**
   * FR-04-041: a repeated finish from the same signer, with the session that
   * signed, returns the original outcome instead of an error.
   */
  private async replayOf(
    tx: Transaction,
    link: SignerLink,
    request: SignerRequest,
    now: Date,
  ): Promise<FinishResult | null> {
    if (link.recipient.status !== 'signed' || link.tokenVersion !== link.recipient.tokenVersion) {
      return null;
    }
    const session = await this.access.activeSession(tx, link, request.sessionSecret, now);
    if (!session) throw new SignerSessionRequired();
    return {
      envelopeCompleted: link.envelope.status === 'completed',
      sealed: (await this.access.sealedCopy(tx, link)) !== null,
    };
  }

  /** BR-04-07, AC-04-14: a changed or missing file blocks signing and alerts operations. */
  private async assertDocumentsUnchanged(docs: readonly DocumentRow[]): Promise<void> {
    for (const d of docs) {
      const bytes = await this.storage.getObject(d.storageKey);
      const hash = bytes ? createHash('sha256').update(bytes).digest('hex') : null;
      if (!d.hashAtSend || hash !== d.hashAtSend) {
        // Picked up by log-based alerting (operations team).
        this.logger.error(
          `[ALERT] document-hash-mismatch envelope=${d.envelopeId} document=${d.id} expected=${d.hashAtSend} actual=${hash ?? 'missing'}`,
        );
        throw new StateConflict('documentChanged');
      }
    }
  }

  private async requireConsent(tx: Transaction, signer: VerifiedSigner): Promise<void> {
    const [row] = await tx
      .select({ id: consents.id })
      .from(consents)
      .where(
        and(
          eq(consents.recipientId, signer.recipient.id),
          eq(consents.organizationId, signer.recipient.organizationId),
        ),
      );
    if (!row) throw new StateConflict('consentRequired');
  }

  private documentsOf(tx: Transaction, envelope: EnvelopeRow): Promise<DocumentRow[]> {
    return tx
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, envelope.organizationId),
          eq(documents.envelopeId, envelope.id),
        ),
      )
      .orderBy(asc(documents.order));
  }

  private ownFields(tx: Transaction, signer: VerifiedSigner) {
    return tx
      .select()
      .from(fields)
      .where(
        and(
          eq(fields.organizationId, signer.recipient.organizationId),
          eq(fields.envelopeId, signer.envelope.id),
          eq(fields.recipientId, signer.recipient.id),
        ),
      )
      .for('update');
  }

  private recipientsOf(tx: Transaction, envelopeId: string): Promise<RecipientRow[]> {
    return tx
      .select()
      .from(recipients)
      .where(eq(recipients.envelopeId, envelopeId))
      .orderBy(asc(recipients.routingOrder), asc(recipients.createdAt), asc(recipients.id));
  }

  private async sender(
    tx: Transaction,
    envelope: EnvelopeRow,
  ): Promise<{ name: string; email: string } | null> {
    const [row] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, envelope.senderId));
    return row ?? null;
  }

  /** Delivery failures never undo a committed action (FRD-07 retries). */
  private async dispatch(outbox: EnvelopeNotification[]): Promise<void> {
    if (outbox.length === 0) return;
    try {
      await this.notifier.send(outbox);
    } catch (error) {
      this.logger.error(`Failed to send ${outbox.length} notification(s): ${String(error)}`);
    }
  }
}
