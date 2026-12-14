import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, sql } from 'drizzle-orm';
import { AuditService } from '@signatrak/server/audit';
import { DATABASE, Notifier } from '@signatrak/server/core';
import {
  emailSuppressions,
  envelopes,
  notifications,
  users,
  type Database,
  type NotificationRow,
  type Transaction,
} from '@signatrak/server/db';
import {
  isAuditedDelivery,
  isSignerRequest,
  LIMITS,
  maskEmail,
  maskPhone,
  nextNotificationStatus,
  suppresses,
  type DeliveryEvent,
  type NotificationStatus,
} from '@signatrak/shared/domain';

export type DeliveryResult = 'updated' | 'ignored' | 'unknown';

export interface DeliveryDetail {
  /** Resend's bounce type (Permanent, Transient) or our own reason (suppressed, refused). */
  reason?: string;
  at?: Date;
}

const DAY_MS = 86_400_000;

/**
 * FR-07-020, FR-07-021, BR-07-05: what happens when the provider reports on an
 * email, or the dispatcher gives up on one for good: the status moves, bounced
 * addresses are suppressed, signer deliveries go on the audit trail, and the
 * sender hears about a request that never arrived.
 */
@Injectable()
export class DeliveryTracker {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
  ) {}

  /** A webhook event for the message the provider knows as `providerMessageId`. */
  async record(
    providerMessageId: string,
    event: DeliveryEvent,
    detail: DeliveryDetail = {},
  ): Promise<DeliveryResult> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(notifications)
        .where(eq(notifications.providerMessageId, providerMessageId))
        .for('update');
      if (!row) return 'unknown';
      const next = nextNotificationStatus(row.status, event);
      // AC-07-07: a repeated or out-of-order event changes nothing.
      if (!next) return 'ignored';
      await this.move(tx, row, next, detail);
      return 'updated';
    });
  }

  /** FRD-07 "Audit events": Twilio accepted an SMS code; the trail shows the masked phone. */
  async smsSent(tx: Transaction, row: NotificationRow): Promise<void> {
    if (!row.envelopeId) return;
    await this.audit.record(tx, {
      organizationId: row.organizationId,
      envelopeId: row.envelopeId,
      actor: { kind: 'system' },
      type: 'recipient.sms_sent',
      payload: { recipientId: row.recipientId, phone: maskPhone(row.toAddress) },
    });
  }

  /** BR-07-05: whether the address is suppressed now. */
  async isSuppressed(email: string, now = new Date()): Promise<boolean> {
    const [hit] = await this.db
      .select({ email: emailSuppressions.email })
      .from(emailSuppressions)
      .where(
        and(eq(emailSuppressions.email, email.toLowerCase()), gt(emailSuppressions.expiresAt, now)),
      );
    return Boolean(hit);
  }

  /**
   * Moves `row` to `next` inside `tx` and does what that status calls for. The
   * payload is wiped too, in case the row was still queued (BR-07-01).
   */
  async move(
    tx: Transaction,
    row: NotificationRow,
    next: NotificationStatus,
    detail: DeliveryDetail = {},
  ): Promise<void> {
    const at = detail.at ?? new Date();
    await tx
      .update(notifications)
      .set({
        status: next,
        payloadEncrypted: null,
        ...(next === 'delivered' ? { deliveredAt: at } : {}),
        ...(next === 'failed' || suppresses(next) ? { lastError: detail.reason ?? next } : {}),
      })
      .where(eq(notifications.id, row.id));

    if (row.channel === 'email' && suppresses(next)) {
      const expiresAt = new Date(at.getTime() + LIMITS.bounceSuppressionDays * DAY_MS);
      await tx
        .insert(emailSuppressions)
        .values({ email: row.toAddress.toLowerCase(), reason: next, createdAt: at, expiresAt })
        .onConflictDoUpdate({
          target: emailSuppressions.email,
          set: { reason: next, createdAt: at, expiresAt: sql`excluded.expires_at` },
        });
    }

    if (!row.envelopeId) return;
    const base = {
      organizationId: row.organizationId,
      envelopeId: row.envelopeId,
      actor: { kind: 'system' } as const,
    };
    if (next === 'delivered' && isAuditedDelivery(row.kind, row.audience)) {
      await this.audit.record(tx, {
        ...base,
        type: 'recipient.email_delivered',
        payload: { recipientId: row.recipientId, kind: row.kind, email: maskEmail(row.toAddress) },
      });
    }
    const undelivered = next === 'bounced' || next === 'complained' || next === 'failed';
    if (undelivered && row.channel === 'email' && isSignerRequest(row.kind)) {
      await this.audit.record(tx, {
        ...base,
        type: 'recipient.email_bounced',
        payload: {
          recipientId: row.recipientId,
          kind: row.kind,
          email: maskEmail(row.toAddress),
          status: next,
          ...(detail.reason ? { reason: detail.reason } : {}),
        },
      });
      await this.tellSender(tx, row);
    }
  }

  /** FR-07-021: the `delivery_bounced` email to the envelope's sender. */
  private async tellSender(tx: Transaction, row: NotificationRow): Promise<void> {
    if (!row.envelopeId) return;
    const [envelope] = await tx
      .select({ id: envelopes.id, title: envelopes.title, senderId: envelopes.senderId })
      .from(envelopes)
      .where(
        and(eq(envelopes.id, row.envelopeId), eq(envelopes.organizationId, row.organizationId)),
      );
    if (!envelope) return;
    const [sender] = await tx
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, envelope.senderId));
    if (!sender) return;
    await this.notifier.enqueue(tx, [
      {
        kind: 'delivery_bounced',
        envelopeId: envelope.id,
        envelopeTitle: envelope.title,
        recipientEmail: row.toAddress,
        to: sender,
        audience: 'sender',
      },
    ]);
  }
}
