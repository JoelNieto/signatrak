import { UseGuards } from '@nestjs/common';
import {
  Args,
  Context,
  ID,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { EnvelopesService } from '@signatrak/server/envelopes';
import type { EnvelopeRow } from '@signatrak/server/db';
import type { GqlContext } from '../common/gql-context';
import {
  CreateEnvelopeInput,
  DocumentModel,
  EnvelopeFilterInput,
  EnvelopeModel,
  EnvelopePageModel,
  FieldModel,
  RecipientModel,
} from './envelope.models';
import { ENVELOPE_UPDATED, EnvelopeEvents, type EnvelopeUpdatedEvent } from './envelope-events';

@Resolver(() => EnvelopeModel)
@UseGuards(ActorGuard)
export class EnvelopesResolver {
  constructor(
    private readonly service: EnvelopesService,
    private readonly events: EnvelopeEvents,
  ) {}

  /** FR-03-060..063 */
  @Query(() => EnvelopePageModel)
  envelopes(
    @CurrentActor() actor: Actor,
    @Args('filter', { type: () => EnvelopeFilterInput, nullable: true })
    filter?: EnvelopeFilterInput,
    @Args('page', { type: () => Int, defaultValue: 1 }) page = 1,
    @Args('pageSize', { type: () => Int, defaultValue: 25 }) pageSize = 25,
  ) {
    return this.service.list(actor, filter ?? {}, { page, pageSize });
  }

  @Query(() => EnvelopeModel)
  envelope(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    return this.service.get(actor, id);
  }

  @Mutation(() => EnvelopeModel)
  async createEnvelope(
    @CurrentActor() actor: Actor,
    @Args('input', { type: () => CreateEnvelopeInput }) input: CreateEnvelopeInput,
  ) {
    const envelope = await this.service.createDraft(actor, input);
    await this.events.publishUpdated({
      organizationId: actor.organizationId,
      envelopeId: envelope.id,
    });
    return envelope;
  }

  /** FR-03-051: live status while the detail page is open. */
  @Subscription(() => EnvelopeModel, {
    filter: (event: EnvelopeUpdatedEvent, variables: { id: string }, ctx: GqlContext) =>
      event.envelopeId === variables.id && event.organizationId === ctx.req.actor?.organizationId,
    resolve(this: EnvelopesResolver, event: EnvelopeUpdatedEvent, _vars: unknown, ctx: GqlContext) {
      // Re-read through the service so visibility rules apply to every push.
      return this.service.get(ctx.req.actor as Actor, event.envelopeId);
    },
  })
  envelopeUpdated(@Args('id', { type: () => ID }) _id: string) {
    return this.events.pubSub.asyncIterableIterator(ENVELOPE_UPDATED);
  }

  @ResolveField(() => [DocumentModel], { complexity: 10 })
  documents(
    @Parent() envelope: EnvelopeRow,
    @CurrentActor() actor: Actor,
    @Context() ctx: GqlContext,
  ) {
    return ctx.loaders(this.service, actor).documentsByEnvelope.load(envelope.id);
  }

  @ResolveField(() => [RecipientModel], { complexity: 10 })
  recipients(
    @Parent() envelope: EnvelopeRow,
    @CurrentActor() actor: Actor,
    @Context() ctx: GqlContext,
  ) {
    return ctx.loaders(this.service, actor).recipientsByEnvelope.load(envelope.id);
  }

  @ResolveField(() => [FieldModel], { complexity: 20 })
  fields(
    @Parent() envelope: EnvelopeRow,
    @CurrentActor() actor: Actor,
    @Context() ctx: GqlContext,
  ) {
    return ctx.loaders(this.service, actor).fieldsByEnvelope.load(envelope.id);
  }
}
