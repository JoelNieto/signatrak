import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { apiKeys, memberships, type Database } from '@signatrak/server/db';
import { DATABASE } from '@signatrak/server/core';
import { AdminNotices } from './admin-notices';

/**
 * FR-08-006: when a key's send-as member leaves or loses the right to send,
 * the key stops working at once (`keySenderInactive`, in ApiKeysService) and
 * the Owner and Admins are told once, here. Picking another sender re-arms it.
 */
@Injectable()
export class KeySenderWatch {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly notices: AdminNotices,
  ) {}

  async run(now = new Date()): Promise<number> {
    const sends: (() => Promise<void>)[] = [];
    const count = await this.db.transaction(async (tx) => {
      const stale = await tx
        .select({ id: apiKeys.id, organizationId: apiKeys.organizationId, name: apiKeys.name })
        .from(apiKeys)
        .leftJoin(
          memberships,
          and(
            eq(memberships.organizationId, apiKeys.organizationId),
            eq(memberships.userId, apiKeys.sendAsUserId),
          ),
        )
        .where(
          and(
            isNull(apiKeys.revokedAt),
            isNull(apiKeys.senderInactiveNotifiedAt),
            sql`(${memberships.role} is null or ${memberships.role} not in ('owner', 'admin', 'member'))`,
          ),
        )
        .for('update', { of: apiKeys, skipLocked: true });
      for (const key of stale) {
        await tx
          .update(apiKeys)
          .set({ senderInactiveNotifiedAt: now })
          .where(eq(apiKeys.id, key.id));
        sends.push(
          await this.notices.record(tx, {
            organizationId: key.organizationId,
            kind: 'api_key_sender_inactive',
            subject: key.name,
          }),
        );
      }
      return stale.length;
    });
    for (const send of sends) await send();
    return count;
  }
}
