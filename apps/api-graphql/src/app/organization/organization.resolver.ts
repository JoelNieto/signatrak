import { UseGuards } from '@nestjs/common';
import { Args, Context, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import { BetterAuthSessions, OrganizationService, type RequestInfo } from '@signatrak/server/auth';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import type { MemberRole } from '@signatrak/shared/domain';
import type { GqlContext } from '../common/gql-context';
import { MemberRoleEnum, MyOrganizationModel } from '../account/account.models';
import {
  InvitationModel,
  InviteMembersInput,
  InviteResultModel,
  MemberModel,
  OrganizationModel,
  UpdateOrganizationSettingsInput,
} from './organization.models';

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

/** FRD-02 "API surface": the actor's organization, its members and invitations. */
@Resolver(() => OrganizationModel)
@UseGuards(ActorGuard)
export class OrganizationResolver {
  constructor(
    private readonly organizations: OrganizationService,
    private readonly sessions: BetterAuthSessions,
  ) {}

  /** FR-02-021 */
  @Query(() => OrganizationModel)
  organization(@CurrentActor() actor: Actor) {
    return this.organizations.organization(actor);
  }

  /** FR-02-010 */
  @Query(() => [MemberModel])
  members(
    @CurrentActor() actor: Actor,
    @Args('search', { type: () => String, nullable: true }) search?: string | null,
  ) {
    return this.organizations.members(actor, search);
  }

  /** FR-02-004 */
  @Query(() => [InvitationModel])
  invitations(@CurrentActor() actor: Actor) {
    return this.organizations.invitations(actor);
  }

  /** FR-02-001, FR-02-005 */
  @Mutation(() => InviteResultModel)
  inviteMembers(
    @CurrentActor() actor: Actor,
    @Args('input') input: InviteMembersInput,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.inviteMembers(actor, input.emails, input.role, requestInfo(ctx));
  }

  /** FR-02-004 */
  @Mutation(() => Boolean)
  resendInvitation(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.resendInvitation(actor, id, requestInfo(ctx));
  }

  /** FR-02-004 */
  @Mutation(() => Boolean)
  revokeInvitation(
    @CurrentActor() actor: Actor,
    @Args('id', { type: () => ID }) id: string,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.revokeInvitation(actor, id, requestInfo(ctx));
  }

  /** FR-02-011 */
  @Mutation(() => MemberModel)
  changeMemberRole(
    @CurrentActor() actor: Actor,
    @Args('userId', { type: () => ID }) userId: string,
    @Args('role', { type: () => MemberRoleEnum }) role: MemberRole,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.changeMemberRole(actor, userId, role, requestInfo(ctx));
  }

  /** FR-02-012 */
  @Mutation(() => Boolean)
  removeMember(
    @CurrentActor() actor: Actor,
    @Args('userId', { type: () => ID }) userId: string,
    @Args('handOverTo', { type: () => ID }) handOverTo: string,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.removeMember(actor, userId, handOverTo, requestInfo(ctx));
  }

  /** FR-02-013 */
  @Mutation(() => Boolean)
  leaveOrganization(
    @CurrentActor() actor: Actor,
    @Args('handOverTo', { type: () => ID, nullable: true }) handOverTo: string | null,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.leaveOrganization(actor, handOverTo, requestInfo(ctx));
  }

  /** FR-02-014: needs a fresh session (BR-01-07). */
  @Mutation(() => Boolean)
  async transferOwnership(
    @CurrentActor() actor: Actor,
    @Args('userId', { type: () => ID }) userId: string,
    @Context() ctx: GqlContext,
  ) {
    const session = await this.sessions.userFrom(ctx.req.headers);
    return this.organizations.transferOwnership(actor, userId, {
      ...requestInfo(ctx),
      signedInAt: session?.signedInAt ?? null,
    });
  }

  /** FR-02-020: the web app then makes it active (POST /v1/session/organization). */
  @Mutation(() => MyOrganizationModel)
  createOrganization(
    @CurrentActor() actor: Actor,
    @Args('name') name: string,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.createOrganization(actor, name, requestInfo(ctx));
  }

  /** FR-02-021, FR-02-022 */
  @Mutation(() => OrganizationModel)
  updateOrganizationSettings(
    @CurrentActor() actor: Actor,
    @Args('input') input: UpdateOrganizationSettingsInput,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.updateSettings(
      actor,
      {
        name: input.name ?? undefined,
        defaultExpiryDays: input.defaultExpiryDays ?? undefined,
        remindersEnabled: input.remindersEnabled ?? undefined,
        reminderIntervalDays: input.reminderIntervalDays ?? undefined,
        requireTwoFactor: input.requireTwoFactor ?? undefined,
      },
      requestInfo(ctx),
    );
  }

  /** FR-02-031: null or empty goes back to the SignaTrak colour. */
  @Mutation(() => OrganizationModel)
  updateBranding(
    @CurrentActor() actor: Actor,
    @Args('colour', { type: () => String, nullable: true }) colour: string | null,
    @Context() ctx: GqlContext,
  ) {
    return this.organizations.updateBranding(actor, colour, requestInfo(ctx));
  }
}
