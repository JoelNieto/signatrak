import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import { DATABASE, type Actor, type MemberActor } from '@signatrak/server/core';
import {
  inAppNotifications,
  notifyNotificationsUpdated,
  type Database,
  type InAppNotificationRow,
} from '@signatrak/server/db';
import { LIMITS } from '@signatrak/shared/domain';

const DAY_MS = 86_400_000;

/** FR-07-050, FR-07-051: the member's bell, scoped to the active organization (XR-03). */
@Injectable()
export class InAppNotificationsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  /** The latest items, newest first. */
  async list(actor: Actor, limit: number = LIMITS.inAppNotificationListSize) {
    const member = memberOf(actor);
    return this.db
      .select()
      .from(inAppNotifications)
      .where(this.mine(member))
      .orderBy(desc(inAppNotifications.createdAt))
      .limit(Math.min(Math.max(limit, 1), LIMITS.inAppNotificationListSize));
  }

  async unreadCount(actor: Actor): Promise<number> {
    const member = memberOf(actor);
    const [row] = await this.db
      .select({ n: count() })
      .from(inAppNotifications)
      .where(and(this.mine(member), isNull(inAppNotifications.readAt)));
    return row?.n ?? 0;
  }

  /** FR-07-051: opening the list marks the shown items read. Ids of others are ignored. */
  async markRead(actor: Actor, ids: readonly string[], now = new Date()): Promise<number> {
    const member = memberOf(actor);
    if (ids.length === 0) return this.unreadCount(actor);
    await this.db.transaction(async (tx) => {
      await tx
        .update(inAppNotifications)
        .set({ readAt: now })
        .where(
          and(
            this.mine(member),
            inArray(inAppNotifications.id, [...ids]),
            isNull(inAppNotifications.readAt),
          ),
        );
      await notifyNotificationsUpdated(tx, {
        organizationId: member.organizationId,
        userId: member.userId,
      });
    });
    return this.unreadCount(actor);
  }

  /** FR-07-051: "Marcar todo como leído". */
  async markAllRead(actor: Actor, now = new Date()): Promise<number> {
    const member = memberOf(actor);
    await this.db.transaction(async (tx) => {
      await tx
        .update(inAppNotifications)
        .set({ readAt: now })
        .where(and(this.mine(member), isNull(inAppNotifications.readAt)));
      await notifyNotificationsUpdated(tx, {
        organizationId: member.organizationId,
        userId: member.userId,
      });
    });
    return 0;
  }

  /** FR-07-051: items older than 90 days are removed. */
  async purgeOld(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - LIMITS.inAppNotificationRetentionDays * DAY_MS);
    const removed = await this.db
      .delete(inAppNotifications)
      .where(lt(inAppNotifications.createdAt, cutoff))
      .returning({ id: inAppNotifications.id });
    return removed.length;
  }

  private mine(member: MemberActor) {
    return and(
      eq(inAppNotifications.userId, member.userId),
      eq(inAppNotifications.organizationId, member.organizationId),
    );
  }
}

export type InAppNotification = InAppNotificationRow;

function memberOf(actor: Actor): MemberActor {
  if (actor.kind !== 'member') throw new NotFoundException();
  return actor;
}
