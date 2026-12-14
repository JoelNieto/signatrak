import { UseGuards } from '@nestjs/common';
import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import type { RecipientRow } from '@signatrak/server/db';
import { EnvelopesService } from '@signatrak/server/envelopes';
import type { RecipientDeliveryStatus } from '@signatrak/shared/domain';
import type { GqlContext } from '../common/gql-context';
import { RecipientDeliveryStatusEnum, RecipientModel } from './envelope.models';

@Resolver(() => RecipientModel)
@UseGuards(ActorGuard)
export class RecipientResolver {
  constructor(private readonly service: EnvelopesService) {}

  /** FR-07-021, FR-07-022: shows "Correo rebotado" so the sender can correct the address. */
  @ResolveField(() => RecipientDeliveryStatusEnum, { nullable: true, complexity: 5 })
  deliveryStatus(
    @Parent() recipient: RecipientRow,
    @CurrentActor() actor: Actor,
    @Context() ctx: GqlContext,
  ): Promise<RecipientDeliveryStatus | null> {
    return ctx.loaders(this.service, actor).deliveryByRecipient.load(recipient.id);
  }
}
