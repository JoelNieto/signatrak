import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import {
  Notifier,
  SERVER_ENV,
  type EnvelopeNotification,
  type ServerEnv,
} from '@signatrak/server/core';
import { envelopes, notifications, type Transaction } from '@signatrak/server/db';
import { NotificationQueue } from './notification-queue';
import { PayloadCipher } from './payload-crypto';

/** Where a notification goes: SMS codes to the phone, everything else by email (FR-07-040). */
export function addressOf(n: EnvelopeNotification): {
  channel: 'email' | 'sms';
  toAddress: string;
} {
  if (n.kind === 'verification_code' && n.channel === 'sms' && n.to.phone) {
    return { channel: 'sms', toAddress: n.to.phone };
  }
  return { channel: 'email', toAddress: n.to.email };
}

function recipientIdOf(n: EnvelopeNotification): string | null {
  return 'recipientId' in n.to && typeof n.to.recipientId === 'string' ? n.to.recipientId : null;
}

/**
 * FR-07-001: a `notifications` row and a pg-boss job per notification, both in
 * the caller's transaction. BR-07-01: the payload is stored encrypted.
 */
@Injectable()
export class QueuedNotifier extends Notifier {
  private readonly cipher: PayloadCipher;

  constructor(
    private readonly queue: NotificationQueue,
    @Inject(SERVER_ENV) env: Pick<ServerEnv, 'NOTIFICATIONS_KEY'>,
  ) {
    super();
    this.cipher = new PayloadCipher(env.NOTIFICATIONS_KEY);
  }

  async enqueue(tx: Transaction, list: readonly EnvelopeNotification[]): Promise<void> {
    if (list.length === 0) return;
    const envelopeIds = [...new Set(list.map((n) => n.envelopeId))];
    const owners = await tx
      .select({ id: envelopes.id, organizationId: envelopes.organizationId })
      .from(envelopes)
      .where(inArray(envelopes.id, envelopeIds));
    const organizationOf = new Map(owners.map((e) => [e.id, e.organizationId]));

    const rows = list.map((n) => {
      const id = randomUUID();
      const organizationId = organizationOf.get(n.envelopeId);
      if (!organizationId) throw new Error(`Notification for unknown envelope ${n.envelopeId}`);
      return {
        id,
        organizationId,
        envelopeId: n.envelopeId,
        recipientId: recipientIdOf(n),
        kind: n.kind,
        audience: 'audience' in n ? n.audience : null,
        ...addressOf(n),
        payloadEncrypted: this.cipher.encrypt(id, n),
      };
    });
    await tx.insert(notifications).values(rows);
    await this.queue.add(
      tx,
      rows.map((r) => r.id),
    );
  }
}
