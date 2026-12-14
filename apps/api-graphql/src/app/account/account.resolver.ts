import { UseGuards } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { AccountService } from '@signatrak/server/auth';
import {
  ActorGuard,
  AllowPendingTwoFactor,
  CurrentActor,
  type Actor,
} from '@signatrak/server/core';
import { MeModel, SecurityEventModel, UpdateProfileInput } from './account.models';

@Resolver(() => MeModel)
@UseGuards(ActorGuard)
export class AccountResolver {
  constructor(private readonly account: AccountService) {}

  /**
   * The signed-in member and their organizations (FR-01-040, FR-01-012). Open
   * while two-step verification is pending, so the app can ask for it (FR-02-022).
   */
  @Query(() => MeModel)
  @AllowPendingTwoFactor()
  me(@CurrentActor() actor: Actor) {
    return this.account.me(actor);
  }

  /** FRD-01 "Events and audit": the member's recent account activity. */
  @Query(() => [SecurityEventModel])
  securityEvents(@CurrentActor() actor: Actor) {
    return this.account.securityEvents(actor);
  }

  /** FR-01-050. */
  @Mutation(() => MeModel)
  updateProfile(@CurrentActor() actor: Actor, @Args('input') input: UpdateProfileInput) {
    return this.account.updateProfile(actor, input);
  }
}
