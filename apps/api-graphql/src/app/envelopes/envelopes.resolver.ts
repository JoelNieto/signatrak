import { UseGuards } from '@nestjs/common';
import {
  Args,
  Context,
  ID,
  Int,
  Parent,
  Query,
  ResolveField,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import {
  canManage,
  DocumentsService,
  EnvelopeLifecycleService,
  EnvelopesService,
  SealedFilesService,
} from '@signatrak/server/envelopes';
import { AuditService } from '@signatrak/server/audit';
import { allowedSenderActions, LIMITS } from '@signatrak/shared/domain';
import { senderFieldsOf, signerFieldsOf, type EnvelopeRow } from '@signatrak/server/db';
import type { GqlContext } from '../common/gql-context';
import {
  AuditEventModel,
  DocumentModel,
  EnvelopeFilterInput,
  EnvelopeModel,
  EnvelopeCountsModel,
  EnvelopePageModel,
  FieldModel,
  SenderFieldModel,
  EnvelopeListChangeModel,
  RecipientModel,
  RecipientSuggestionModel,
  SealingModel,
  SendIssueModel,
  SenderActionEnum,
} from './envelope.models';
import { ENVELOPE_UPDATED, EnvelopeEvents, type EnvelopeUpdatedEvent } from './envelope-events';

@Resolver(() => EnvelopeModel)
@UseGuards(ActorGuard)
export class EnvelopesResolver {
  constructor(
    private readonly service: EnvelopesService,
    private readonly lifecycle: EnvelopeLifecycleService,
    private readonly documentsService: DocumentsService,
    private readonly audit: AuditService,
    private readonly events: EnvelopeEvents,
    private readonly sealedFiles: SealedFilesService,
  ) {}

  /** FR-03-003: a short-lived URL of a page image for the editor. */
  @Query(() => String)
  pageImageUrl(
    @CurrentActor() actor: Actor,
    @Args('documentId', { type: () => ID }) documentId: string,
    @Args('page', { type: () => Int }) page: number,
  ) {
    return this.documentsService.pageImageUrl(actor, documentId, page);
  }

  /** FR-03-012 */
  @Query(() => [RecipientSuggestionModel])
  recipientSuggestions(
    @CurrentActor() actor: Actor,
    @Args('query', { type: () => String }) query: string,
  ) {
    return this.service.recipientSuggestions(actor, query);
  }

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

  /** Counts for the sidebar's envelope views (FR-03-061). */
  @Query(() => EnvelopeCountsModel)
  envelopeCounts(@CurrentActor() actor: Actor) {
    return this.service.counts(actor);
  }

  @Query(() => EnvelopeModel)
  envelope(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    return this.service.get(actor, id);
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

  /** Changes to any envelope of the organization; the list refetches (FR-03-060). */
  @Subscription(() => EnvelopeListChangeModel, {
    filter: (event: EnvelopeUpdatedEvent, _vars: unknown, ctx: GqlContext) =>
      event.organizationId === ctx.req.actor?.organizationId,
    resolve: (event: EnvelopeUpdatedEvent) => ({ envelopeId: event.envelopeId }),
  })
  envelopeListUpdated() {
    return this.events.pubSub.asyncIterableIterator(ENVELOPE_UPDATED);
  }

  /** What the actor can do now (FRD-03 "States and transitions"); empty if not theirs to manage. */
  @ResolveField(() => [SenderActionEnum])
  allowedActions(@Parent() envelope: EnvelopeRow, @CurrentActor() actor: Actor) {
    return canManage(actor, envelope) ? allowedSenderActions(envelope.status) : [];
  }

  /** FR-03-064: the member must sign this envelope now; the app shows "Firmar". */
  @ResolveField(() => Boolean)
  canSign(
    @Parent() envelope: EnvelopeRow,
    @CurrentActor() actor: Actor,
    @Context() ctx: GqlContext,
  ) {
    return ctx.loaders(this.service, actor).signableByActor.load(envelope.id);
  }

  /** BR-03-12: when an untouched draft will be deleted; the app warns 7 days before. */
  @ResolveField(() => Date, { nullable: true })
  draftDeletesAt(@Parent() envelope: EnvelopeRow) {
    if (envelope.status !== 'draft') return null;
    return new Date(envelope.updatedAt.getTime() + LIMITS.draftRetentionDays * 86_400_000);
  }

  /** FR-03-033 / FR-03-040: what blocks sending a draft. Empty once sent. */
  @ResolveField(() => [SendIssueModel], { complexity: 10 })
  async sendIssues(@Parent() envelope: EnvelopeRow, @CurrentActor() actor: Actor) {
    if (envelope.status !== 'draft' || !canManage(actor, envelope)) return [];
    return this.lifecycle.sendIssues(actor, envelope.id);
  }

  /**
   * FR-03-050, FR-06-004: the full audit trail, oldest first, for those who
   * manage the envelope (XR-04); other members who can see it get none.
   */
  @ResolveField(() => [AuditEventModel], { complexity: 20 })
  async auditTrail(@Parent() envelope: EnvelopeRow, @CurrentActor() actor: Actor) {
    if (!canManage(actor, envelope)) return [];
    const events = await this.audit.list(envelope.organizationId, envelope.id);
    return events.map((e) => {
      const payload = (e.payload ?? {}) as Record<string, unknown>;
      const who = e.actor as { kind?: string; name?: string };
      return {
        id: e.id,
        type: e.type,
        occurredAt: e.occurredAt,
        actorKind: who.kind ?? 'system',
        actorName: typeof who.name === 'string' ? who.name : null,
        ip: e.ip,
        userAgent: e.userAgent,
        recipientId: typeof payload['recipientId'] === 'string' ? payload['recipientId'] : null,
        payloadJson: JSON.stringify(payload),
        hash: e.hash,
      };
    });
  }

  /** FR-06-005: whether the stored events still chain; null for those who cannot see the trail. */
  @ResolveField(() => Boolean, { nullable: true, complexity: 20 })
  async auditChainValid(@Parent() envelope: EnvelopeRow, @CurrentActor() actor: Actor) {
    if (!canManage(actor, envelope)) return null;
    return (await this.audit.verify(envelope.organizationId, envelope.id)).valid;
  }

  /** FR-06-042: sealing state of a completed envelope. */
  @ResolveField(() => SealingModel, { complexity: 5 })
  sealing(@Parent() envelope: EnvelopeRow) {
    return this.sealedFiles.state(envelope);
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

  @ResolveField(() => [FieldModel], { complexity: 20, description: 'Fields signers fill' })
  async fields(
    @Parent() envelope: EnvelopeRow,
    @CurrentActor() actor: Actor,
    @Context() ctx: GqlContext,
  ) {
    return signerFieldsOf(
      await ctx.loaders(this.service, actor).fieldsByEnvelope.load(envelope.id),
    );
  }

  @ResolveField(() => [SenderFieldModel], { complexity: 20, description: 'FR-05-050' })
  async senderFields(
    @Parent() envelope: EnvelopeRow,
    @CurrentActor() actor: Actor,
    @Context() ctx: GqlContext,
  ) {
    return senderFieldsOf(
      await ctx.loaders(this.service, actor).fieldsByEnvelope.load(envelope.id),
    );
  }
}
