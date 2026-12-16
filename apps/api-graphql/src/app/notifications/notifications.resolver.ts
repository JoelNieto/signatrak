import { UseGuards } from '@nestjs/common';
import { Args, ID, Int, Mutation, Query, Resolver, Subscription } from '@nestjs/graphql';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import type { InAppNotificationRow } from '@signatrak/server/db';
import { InAppNotificationsService } from '@signatrak/server/notifications';
import type { InAppNotificationKind } from '@signatrak/shared/domain';
import type { GqlContext } from '../common/gql-context';
import {
  EnvelopeEvents,
  NOTIFICATIONS_UPDATED,
  type NotificationsUpdatedEvent,
} from '../envelopes/envelope-events';
import { InAppNotificationModel } from './notification.models';

function toModel(row: InAppNotificationRow): InAppNotificationModel {
  const p = row.params;
  return {
    id: row.id,
    kind: row.kind as InAppNotificationKind,
    envelopeId: row.envelopeId,
    envelopeTitle: p['envelopeTitle'] ?? '',
    signerName: p['signerName'] ?? null,
    recipientEmail: p['recipientEmail'] ?? null,
    expiresAt: p['expiresAt'] ? new Date(p['expiresAt']) : null,
    subject: p['subject'] ?? null,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

/** FR-07-050, FR-07-051: the member's notification bell. */
@Resolver(() => InAppNotificationModel)
@UseGuards(ActorGuard)
export class NotificationsResolver {
  constructor(
    private readonly bell: InAppNotificationsService,
    private readonly events: EnvelopeEvents,
  ) {}

  @Query(() => [InAppNotificationModel])
  async notifications(@CurrentActor() actor: Actor) {
    return (await this.bell.list(actor)).map(toModel);
  }

  @Query(() => Int)
  unreadNotificationCount(@CurrentActor() actor: Actor) {
    return this.bell.unreadCount(actor);
  }

  /** FR-07-051: opening the list marks the shown items read. Returns the unread count. */
  @Mutation(() => Int)
  markNotificationsRead(
    @CurrentActor() actor: Actor,
    @Args('ids', { type: () => [ID] }) ids: string[],
  ) {
    return this.bell.markRead(actor, ids);
  }

  /** FR-07-051: "Marcar todo como leído". */
  @Mutation(() => Int)
  markAllNotificationsRead(@CurrentActor() actor: Actor) {
    return this.bell.markAllRead(actor);
  }

  /** FR-07-050: the unread count, live. */
  @Subscription(() => Int, {
    filter: (event: NotificationsUpdatedEvent, _vars: unknown, ctx: GqlContext) => {
      const actor = ctx.req.actor;
      return (
        actor?.kind === 'member' &&
        event.userId === actor.userId &&
        event.organizationId === actor.organizationId
      );
    },
    resolve(this: NotificationsResolver, _event: unknown, _vars: unknown, ctx: GqlContext) {
      return this.bell.unreadCount(ctx.req.actor as Actor);
    },
  })
  unreadNotificationCountChanged() {
    return this.events.pubSub.asyncIterableIterator(NOTIFICATIONS_UPDATED);
  }
}
