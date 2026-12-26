import { Inject, UseGuards } from '@nestjs/common';
import { Args, Mutation, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { AccountService, SavedSignatureService } from '@signatrak/server/auth';
import {
  ActorGuard,
  AllowPendingTwoFactor,
  CurrentActor,
  SERVER_ENV,
  smsAvailable,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import type { SignatureKind } from '@signatrak/shared/domain';
import {
  MeModel,
  NotificationPreferencesInput,
  SavedSignaturesModel,
  SaveSignatureInput,
  SecurityEventModel,
  SignatureKindEnum,
  UpdateProfileInput,
} from './account.models';

@Resolver(() => MeModel)
@UseGuards(ActorGuard)
export class AccountResolver {
  constructor(
    private readonly account: AccountService,
    private readonly signatures: SavedSignatureService,
    @Inject(SERVER_ENV)
    private readonly env: Pick<
      ServerEnv,
      'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM'
    >,
  ) {}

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

  /** FR-01-051: the member's saved signature and initials. */
  @Query(() => SavedSignaturesModel)
  savedSignatures(@CurrentActor() actor: Actor) {
    return this.signatures.list(actor);
  }

  /** FR-01-051: saves or replaces the signature or the initials. */
  @Mutation(() => SavedSignaturesModel)
  saveSignature(@CurrentActor() actor: Actor, @Args('input') input: SaveSignatureInput) {
    const { kind, image, ...rest } = input;
    return this.signatures.save(actor, kind, { ...rest, image: Buffer.from(image, 'base64') });
  }

  /** FR-01-051. */
  @Mutation(() => SavedSignaturesModel)
  deleteSignature(
    @CurrentActor() actor: Actor,
    @Args('kind', { type: () => SignatureKindEnum }) kind: SignatureKind,
  ) {
    return this.signatures.remove(actor, kind);
  }

  /** FR-07-052, FR-07-053. */
  @Mutation(() => MeModel)
  updateNotificationPreferences(
    @CurrentActor() actor: Actor,
    @Args('input') input: NotificationPreferencesInput,
  ) {
    const change = Object.fromEntries(
      Object.entries(input).filter(([, v]) => typeof v === 'boolean'),
    );
    return this.account.updateNotificationPreferences(actor, change);
  }

  /** FR-07-041: whether the envelope editor offers SMS verification. */
  @ResolveField(() => Boolean)
  smsAvailable(): boolean {
    return smsAvailable(this.env);
  }
}
