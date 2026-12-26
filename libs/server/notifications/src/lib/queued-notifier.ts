import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import {
  Notifier,
  SERVER_ENV,
  type EnvelopeNotification,
  type ServerEnv,
} from '@signatrak/server/core';
import {
  envelopes,
  inAppNotifications,
  notifications,
  notifyNotificationsUpdated,
  users,
  type Transaction,
} from '@signatrak/server/db';
import {
  inAppKindOf,
  normalizeEmail,
  notificationPreferencesOf,
  preferenceFor,
  wantsEmail,
  type NotificationPreferences,
} from '@signatrak/shared/domain';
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

/** What a bell item shows (FR-07-050); never links, codes or reasons. */
function bellParamsOf(n: EnvelopeNotification): Record<string, string> {
  const params: Record<string, string> = { envelopeTitle: n.envelopeTitle };
  if ('signerName' in n) params['signerName'] = n.signerName;
  if (n.kind === 'delivery_bounced') params['recipientEmail'] = n.recipientEmail;
  if ((n.kind === 'expiring_soon' || n.kind === 'expired') && n.expiresAt) {
    params['expiresAt'] = n.expiresAt.toISOString();
  }
  return params;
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
      .select({
        id: envelopes.id,
        organizationId: envelopes.organizationId,
        senderId: envelopes.senderId,
      })
      .from(envelopes)
      .where(inArray(envelopes.id, envelopeIds));
    const ownerOf = new Map(owners.map((e) => [e.id, e]));
    const preferencesOf = await this.preferencesOf(
      tx,
      list.some((n) => preferenceFor(n.kind, audienceOf(n)) !== null)
        ? [...new Set(owners.map((e) => e.senderId))]
        : [],
    );

    const emails = (n: EnvelopeNotification): boolean => {
      const audience = audienceOf(n);
      const preferences = preferencesOf.get(ownerOf.get(n.envelopeId)?.senderId ?? '');
      return (
        !inAppKindOf(n.kind, audience) || !preferences || wantsEmail(preferences, n.kind, audience)
      );
    };
    // BR-07-08: a sender who is also a recipient gets the sender version only. If they
    // turned that one off, the recipient's still goes out: it is their copy (BR-07-02).
    const toSenders = new Set(
      list.filter((n) => audienceOf(n) === 'sender' && emails(n)).map(eventAndAddress),
    );

    const rows = [];
    const bell = [];
    for (const n of list) {
      const owner = ownerOf.get(n.envelopeId);
      if (!owner) throw new Error(`Notification for unknown envelope ${n.envelopeId}`);
      const audience = audienceOf(n);
      const inAppKind = inAppKindOf(n.kind, audience);
      // FR-07-050: a notice to the sender is also a bell item, even when its email is off (FR-07-053).
      if (inAppKind) {
        bell.push({
          organizationId: owner.organizationId,
          userId: owner.senderId,
          envelopeId: n.envelopeId,
          kind: inAppKind,
          params: bellParamsOf(n),
        });
      }
      if (!emails(n)) continue;
      if (audience !== null && audience !== 'sender' && toSenders.has(eventAndAddress(n))) continue;
      const id = randomUUID();
      rows.push({
        id,
        organizationId: owner.organizationId,
        envelopeId: n.envelopeId,
        recipientId: recipientIdOf(n),
        userId: inAppKind ? owner.senderId : null,
        kind: n.kind,
        audience,
        ...addressOf(n),
        payloadEncrypted: this.cipher.encrypt(id, n),
      });
    }
    if (bell.length > 0) {
      await tx.insert(inAppNotifications).values(bell);
      const members = new Map(bell.map((b) => [`${b.organizationId}:${b.userId}`, b]));
      for (const { organizationId, userId } of members.values()) {
        await notifyNotificationsUpdated(tx, { organizationId, userId });
      }
    }
    if (rows.length === 0) return;
    await tx.insert(notifications).values(rows);
    await this.queue.add(
      tx,
      rows.map((r) => r.id),
    );
  }

  private async preferencesOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<Map<string, NotificationPreferences>> {
    if (userIds.length === 0) return new Map();
    const found = await tx
      .select({ id: users.id, preferences: users.notificationPreferences })
      .from(users)
      .where(inArray(users.id, [...userIds]));
    return new Map(found.map((u) => [u.id, notificationPreferencesOf(u.preferences)]));
  }
}

function audienceOf(n: EnvelopeNotification): string | null {
  return 'audience' in n ? n.audience : null;
}

/** The same event for the same person, whichever version of the email it is. */
function eventAndAddress(n: EnvelopeNotification): string {
  return `${n.envelopeId}:${n.kind}:${normalizeEmail(n.to.email)}`;
}
