import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, gt, inArray, lt, lte, notExists, sql } from 'drizzle-orm';
import {
  adoptedSignatures,
  auditEvents,
  completedArtifacts,
  documents,
  envelopes,
  notifications,
  recipients,
  sealingJobs,
  users,
  type Database,
  type EnvelopeRow,
  type RecipientRow,
  type Transaction,
} from '@signatrak/server/db';
import {
  certificateKey,
  DATABASE,
  pageImageKey,
  sealedPdfKey,
  sealedZipKey,
  signatureImageKey,
  Notifier,
  queueingNotifications,
  SigningLinks,
  StorageService,
  type EnvelopeNotification,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { LIMITS, testEnvelopeCutoff } from '@signatrak/shared/domain';
import { signingRequest } from './notifications';

const PENDING = ['sent', 'viewed'] as const;
const BATCH = 100;
const DAY_MS = 86_400_000;
/** FRD-03 "Audit events": `envelope.expiring_soon` fires 2 days before expiry. */
export const EXPIRING_SOON_MS = 2 * DAY_MS;

export interface JobRun {
  expired: number;
  expiringSoon: number;
  reminded: number;
  draftsDeleted: number;
  testEnvelopesDeleted: number;
}

/**
 * Time-driven envelope work (BR-03-09, BR-03-10, BR-03-12, FR-03-032). Every
 * method takes `now` so tests control the clock. Each envelope is handled in
 * its own transaction with `FOR UPDATE SKIP LOCKED`, so several API instances
 * can run the jobs at once without doing anything twice.
 */
@Injectable()
export class EnvelopeJobsService {
  private readonly logger = new Logger(EnvelopeJobsService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly links: SigningLinks,
    private readonly storage: StorageService,
  ) {}

  async runAll(now: Date = new Date()): Promise<JobRun> {
    // Expire first, so nothing past its date is reminded or warned.
    const expired = await this.expireDue(now);
    return {
      expired,
      expiringSoon: await this.warnExpiringSoon(now),
      reminded: await this.sendAutomaticReminders(now),
      draftsDeleted: await this.deleteStaleDrafts(now),
      testEnvelopesDeleted: await this.deleteOldTestEnvelopes(now),
    };
  }

  /**
   * BR-03-10, AC-03-12: past 23:59 America/Panama on the expiry date, a pending
   * envelope becomes Vencido; the sender and pending signers are told.
   */
  async expireDue(now: Date): Promise<number> {
    const due = await this.db
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(and(inArray(envelopes.status, PENDING), lt(envelopes.expiresAt, now)))
      .orderBy(asc(envelopes.expiresAt))
      .limit(BATCH);

    let count = 0;
    for (const { id } of due) {
      const outbox: EnvelopeNotification[] = [];
      const done = await this.inTransaction(outbox, async (tx) => {
        const envelope = await this.lockPending(tx, id, lt(envelopes.expiresAt, now));
        if (!envelope) return false;
        await tx
          .update(envelopes)
          .set({ status: 'expired', lastActivityAt: now })
          .where(eq(envelopes.id, id));
        await this.audit.record(tx, {
          organizationId: envelope.organizationId,
          envelopeId: id,
          type: 'envelope.expired',
          actor: { kind: 'system' },
          payload: { expiresAt: envelope.expiresAt?.toISOString() },
        });
        outbox.push(...(await this.expiryNotices('expired', tx, envelope)));
        return true;
      });
      if (done) count++;
    }
    return count;
  }

  /** `envelope.expiring_soon`: once per envelope, 2 days before it expires. */
  async warnExpiringSoon(now: Date): Promise<number> {
    const alreadyWarned = sql`(select 1 from ${auditEvents}
      where ${auditEvents.envelopeId} = ${envelopes.id} and ${auditEvents.type} = 'envelope.expiring_soon')`;
    const window = and(
      gt(envelopes.expiresAt, now),
      lte(envelopes.expiresAt, new Date(now.getTime() + EXPIRING_SOON_MS)),
    );
    const due = await this.db
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(and(inArray(envelopes.status, PENDING), window, notExists(alreadyWarned)))
      .limit(BATCH);

    let count = 0;
    for (const { id } of due) {
      const outbox: EnvelopeNotification[] = [];
      const done = await this.inTransaction(outbox, async (tx) => {
        const envelope = await this.lockPending(tx, id, and(window, notExists(alreadyWarned)));
        if (!envelope) return false;
        await this.audit.record(tx, {
          organizationId: envelope.organizationId,
          envelopeId: id,
          type: 'envelope.expiring_soon',
          actor: { kind: 'system' },
          payload: { expiresAt: envelope.expiresAt?.toISOString() },
        });
        outbox.push(...(await this.expiryNotices('expiring_soon', tx, envelope)));
        return true;
      });
      if (done) count++;
    }
    return count;
  }

  /**
   * FR-03-032, BR-03-09: every `reminderIntervalDays` since the last request or
   * reminder, to signers whose turn has started and who have not finished.
   */
  async sendAutomaticReminders(now: Date): Promise<number> {
    const due = await this.db
      .select({ recipientId: recipients.id, envelopeId: recipients.envelopeId })
      .from(recipients)
      .innerJoin(envelopes, eq(envelopes.id, recipients.envelopeId))
      .where(
        and(
          inArray(envelopes.status, PENDING),
          eq(envelopes.reminderEnabled, true),
          gt(envelopes.expiresAt, now),
          eq(recipients.type, 'signer'),
          inArray(recipients.status, PENDING),
          lte(
            sql`coalesce(${recipients.lastReminderAt}, ${recipients.sentAt})`,
            sql`${now}::timestamptz - make_interval(days => ${envelopes.reminderIntervalDays})`,
          ),
        ),
      )
      .limit(BATCH);

    let count = 0;
    for (const { recipientId, envelopeId } of due) {
      const outbox: EnvelopeNotification[] = [];
      const done = await this.inTransaction(outbox, async (tx) => {
        const envelope = await this.lockPending(tx, envelopeId, gt(envelopes.expiresAt, now));
        if (!envelope?.reminderEnabled) return false;
        const [r] = await tx.select().from(recipients).where(eq(recipients.id, recipientId));
        const last = r?.lastReminderAt ?? r?.sentAt;
        if (
          !r ||
          r.type !== 'signer' ||
          !(PENDING as readonly string[]).includes(r.status) ||
          !last ||
          now.getTime() - last.getTime() < envelope.reminderIntervalDays * DAY_MS
        ) {
          return false;
        }
        await tx.update(recipients).set({ lastReminderAt: now }).where(eq(recipients.id, r.id));
        await this.audit.record(tx, {
          organizationId: envelope.organizationId,
          envelopeId,
          type: 'recipient.reminded',
          actor: { kind: 'system' },
          payload: { recipientId: r.id, email: r.email, automatic: true },
        });
        const link = this.links.linkFor(r.id, r.tokenVersion);
        outbox.push(
          signingRequest('reminder', envelope, r, link.url, await this.senderName(tx, envelope)),
        );
        return true;
      });
      if (done) count++;
    }
    return count;
  }

  /**
   * BR-03-12: drafts untouched for 90 days are deleted with their files. The
   * 7-day warning is shown in the app from `draftDeletesAt`.
   */
  async deleteStaleDrafts(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - LIMITS.draftRetentionDays * DAY_MS);
    const stale = await this.db
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(and(eq(envelopes.status, 'draft'), lt(envelopes.updatedAt, cutoff)))
      .limit(BATCH);

    let count = 0;
    for (const { id } of stale) {
      const keys = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .select({ id: envelopes.id })
          .from(envelopes)
          .where(
            and(
              eq(envelopes.id, id),
              eq(envelopes.status, 'draft'),
              lt(envelopes.updatedAt, cutoff),
            ),
          )
          .for('update', { skipLocked: true });
        if (!row) return null;
        const docs = await tx
          .select({ storageKey: documents.storageKey })
          .from(documents)
          .where(eq(documents.envelopeId, id));
        await tx.delete(envelopes).where(eq(envelopes.id, id));
        return docs.map((d) => d.storageKey);
      });
      if (!keys) continue;
      count++;
      if (keys.length > 0) {
        await this.storage.deleteObjects(keys).catch((error: unknown) => {
          this.logger.warn(`Draft ${id}: could not delete files: ${String(error)}`);
        });
      }
    }
    return count;
  }

  /**
   * BR-08-06: test envelopes (FRD-08 D4) are deleted with their trail and
   * files 30 days after creation, whatever their status. Live envelopes are
   * never touched; the audit trigger refuses anything else (migration 0014).
   */
  async deleteOldTestEnvelopes(now: Date): Promise<number> {
    const cutoff = testEnvelopeCutoff(now);
    const due = await this.db
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(and(eq(envelopes.livemode, false), lt(envelopes.createdAt, cutoff)))
      .limit(BATCH);

    let count = 0;
    for (const { id } of due) {
      const keys = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .select({ id: envelopes.id, organizationId: envelopes.organizationId })
          .from(envelopes)
          .where(
            and(
              eq(envelopes.id, id),
              eq(envelopes.livemode, false),
              lt(envelopes.createdAt, cutoff),
            ),
          )
          .for('update', { skipLocked: true });
        if (!row) return null;
        const org = row.organizationId;
        const docs = await tx
          .select({
            id: documents.id,
            storageKey: documents.storageKey,
            pageCount: documents.pageCount,
          })
          .from(documents)
          .where(eq(documents.envelopeId, id));
        const signatures = await tx
          .select({ id: adoptedSignatures.id })
          .from(adoptedSignatures)
          .where(eq(adoptedSignatures.envelopeId, id));
        const people = tx
          .select({ id: recipients.id })
          .from(recipients)
          .where(eq(recipients.envelopeId, id));
        await tx
          .delete(notifications)
          .where(
            sql`${notifications.envelopeId} = ${id} or ${notifications.recipientId} in (${people})`,
          );
        await tx.delete(sealingJobs).where(eq(sealingJobs.envelopeId, id));
        await tx.delete(completedArtifacts).where(eq(completedArtifacts.envelopeId, id));
        await tx.delete(auditEvents).where(eq(auditEvents.envelopeId, id));
        await tx.delete(envelopes).where(eq(envelopes.id, id));
        return [
          ...docs.map((d) => d.storageKey),
          ...docs.flatMap((d) =>
            Array.from({ length: d.pageCount ?? 0 }, (_, i) => pageImageKey(org, d.id, i + 1)),
          ),
          ...signatures.map((s) => signatureImageKey(org, id, s.id)),
          sealedPdfKey(org, id),
          certificateKey(org, id),
          sealedZipKey(org, id),
        ];
      });
      if (!keys) continue;
      count++;
      await this.storage.deleteObjects(keys).catch((error: unknown) => {
        this.logger.warn(`Test envelope ${id}: could not delete files: ${String(error)}`);
      });
    }
    return count;
  }

  /* ───────────── helpers ───────────── */

  private async lockPending(
    tx: Transaction,
    id: string,
    condition: ReturnType<typeof and>,
  ): Promise<EnvelopeRow | undefined> {
    const [row] = await tx
      .select()
      .from(envelopes)
      .where(and(eq(envelopes.id, id), inArray(envelopes.status, PENDING), condition))
      .for('update', { skipLocked: true });
    return row;
  }

  /** The sender, and signers who have not finished and whose turn has started. */
  private async expiryNotices(
    kind: 'expired' | 'expiring_soon',
    tx: Transaction,
    envelope: EnvelopeRow,
  ): Promise<EnvelopeNotification[]> {
    const [sender] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, envelope.senderId));
    const people: RecipientRow[] = await tx
      .select()
      .from(recipients)
      .where(
        and(
          eq(recipients.envelopeId, envelope.id),
          eq(recipients.type, 'signer'),
          inArray(recipients.status, PENDING),
        ),
      );
    const base = {
      kind,
      envelopeId: envelope.id,
      envelopeTitle: envelope.title,
      expiresAt: envelope.expiresAt,
    } as const;
    return [
      ...(sender ? [{ ...base, audience: 'sender' as const, to: sender }] : []),
      ...people.map((r) => ({
        ...base,
        audience: 'signer' as const,
        to: { name: r.name, email: r.email, recipientId: r.id },
      })),
    ];
  }

  private async senderName(tx: Transaction, envelope: EnvelopeRow): Promise<string> {
    const [sender] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, envelope.senderId));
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
