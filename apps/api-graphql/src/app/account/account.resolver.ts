import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { AccountService } from '@signatrak/server/auth';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { MeModel } from './account.models';

@Resolver(() => MeModel)
@UseGuards(ActorGuard)
export class AccountResolver {
  constructor(private readonly account: AccountService) {}

  /** The signed-in member and their organizations (FR-01-040, FR-01-012). */
  @Query(() => MeModel)
  me(@CurrentActor() actor: Actor) {
    return this.account.me(actor);
  }
}
