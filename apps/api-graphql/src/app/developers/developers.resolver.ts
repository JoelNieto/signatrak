import { Inject, UseGuards } from '@nestjs/common';
import { Args, Context, ID, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { BetterAuthSessions } from '@signatrak/server/auth';
import { ActorGuard, CurrentActor, DATABASE, type Actor } from '@signatrak/server/core';
import type { Database } from '@signatrak/server/db';
import {
  ApiKeysService,
  listIntegrationEvents,
  WebhooksService,
  type RequestInfo,
} from '@signatrak/server/integrations';
import type { GqlContext } from '../common/gql-context';
import {
  ApiKeyModel,
  CreateApiKeyInput,
  CreatedApiKeyModel,
  IntegrationEventModel,
  WebhookDeliveryModel,
  WebhookDeliveryPageModel,
  WebhookInput,
  WebhookModel,
  WebhookWithSecretModel,
} from './developers.models';

function first(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

function requestInfo(ctx: GqlContext): RequestInfo {
  const headers = ctx.req.headers;
  return {
    ip: first(headers['x-forwarded-for'])?.split(',')[0]?.trim() || null,
    userAgent: first(headers['user-agent']),
  };
}

/** FRD-08 "Organización > Desarrolladores": API keys, webhooks and the integration log. */
@Resolver(() => ApiKeyModel)
@UseGuards(ActorGuard)
export class DevelopersResolver {
  constructor(
    private readonly keys: ApiKeysService,
    private readonly hooks: WebhooksService,
    private readonly sessions: BetterAuthSessions,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  /** FR-08-003 */
  @Query(() => [ApiKeyModel])
  apiKeys(@CurrentActor() actor: Actor) {
    return this.keys.list(actor);
  }

  /** BR-08-08: Owners and Admins only, like the keys themselves. */
  @Query(() => [IntegrationEventModel])
  async integrationEvents(@CurrentActor() actor: Actor) {
    await this.keys.list(actor);
    return listIntegrationEvents(this.db, actor.organizationId);
  }

  /** FR-08-001, FR-08-002: needs a fresh session (BR-01-07). */
  @Mutation(() => CreatedApiKeyModel)
  async createApiKey(
    @CurrentActor() actor: Actor,
    @Args('input') input: CreateApiKeyInput,
    @Context() ctx: GqlContext,
  ) {
    const session = await this.sessions.userFrom(ctx.req.headers);
    return this.keys.create(actor, input, {
      ...requestInfo(ctx),
      signedInAt: session?.signedInAt ?? null,
    });
  }

  /** FR-08-004 */
  @Mutation(() => ApiKeyModel)
  renameApiKey(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('name') name: string,
    @Context() ctx: GqlContext,
  ) {
    return this.keys.rename(actor, id, name, requestInfo(ctx));
  }

  /** FR-08-006 */
  @Mutation(() => ApiKeyModel)
  changeApiKeySendAs(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('userId', { type: () => ID }) userId: string,
    @Context() ctx: GqlContext,
  ) {
    return this.keys.changeSendAs(actor, id, userId, requestInfo(ctx));
  }

  /** FR-08-004 */
  @Mutation(() => ApiKeyModel)
  revokeApiKey(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Context() ctx: GqlContext,
  ) {
    return this.keys.revoke(actor, id, requestInfo(ctx));
  }

  /** FR-08-040 */
  @Query(() => [WebhookModel])
  webhooks(@CurrentActor() actor: Actor) {
    return this.hooks.list(actor);
  }

  /** FR-08-046: the last 30 days, newest first. */
  @Query(() => WebhookDeliveryPageModel)
  webhookDeliveries(
    @CurrentActor() actor: Actor,
    @Args('webhookId', { type: () => ID }) webhookId: string,
    @Args('limit', { type: () => Int, nullable: true }) limit?: number,
    @Args('cursor', { type: () => String, nullable: true }) cursor?: string | null,
  ) {
    return this.hooks.deliveries(actor, webhookId, Math.min(Math.max(limit ?? 25, 1), 100), cursor);
  }

  /** FR-08-040, FR-08-041 */
  @Mutation(() => WebhookWithSecretModel)
  createWebhook(
    @CurrentActor() actor: Actor,
    @Args('input') input: WebhookInput,
    @Context() ctx: GqlContext,
  ) {
    return this.hooks.create(actor, input, requestInfo(ctx));
  }

  /** FR-08-040 */
  @Mutation(() => WebhookModel)
  updateWebhook(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('input') input: WebhookInput,
    @Context() ctx: GqlContext,
  ) {
    return this.hooks.update(actor, id, input, requestInfo(ctx));
  }

  /** FR-08-045: pause, or turn back on (re-queues nothing). */
  @Mutation(() => WebhookModel)
  setWebhookActive(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Args('active') active: boolean,
    @Context() ctx: GqlContext,
  ) {
    return this.hooks.update(
      actor,
      id,
      { status: active ? 'active' : 'disabled' },
      requestInfo(ctx),
    );
  }

  @Mutation(() => Boolean)
  async deleteWebhook(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Context() ctx: GqlContext,
  ) {
    await this.hooks.remove(actor, id, requestInfo(ctx));
    return true;
  }

  /** FR-08-041 */
  @Mutation(() => WebhookWithSecretModel)
  rotateWebhookSecret(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Context() ctx: GqlContext,
  ) {
    return this.hooks.rotateSecret(actor, id, requestInfo(ctx));
  }

  /** "Enviar prueba": a `ping`. */
  @Mutation(() => WebhookDeliveryModel)
  testWebhook(@CurrentActor() actor: Actor, @Args('id', { type: () => ID }) id: string) {
    return this.hooks.sendTest(actor, id);
  }

  /** FR-08-046 "Reenviar" */
  @Mutation(() => WebhookDeliveryModel)
  replayWebhookDelivery(
    @CurrentActor() actor: Actor,
    @Args('webhookId', { type: () => ID }) webhookId: string,
    @Args('deliveryId', { type: () => ID }) deliveryId: string,
  ) {
    return this.hooks.replay(actor, webhookId, deliveryId);
  }
}
