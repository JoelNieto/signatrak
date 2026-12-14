import { inject, Injectable } from '@angular/core';
import { graphql } from '../gql';
import type { MemberRole, UpdateOrganizationSettingsInput } from '../gql/graphql';
import { GraphqlClient } from '../graphql-client';

const OrganizationQuery = graphql(`
  query Organization {
    organization {
      id
      name
      brandColour
      settings {
        defaultExpiryDays
        remindersEnabled
        reminderIntervalDays
        requireTwoFactor
      }
    }
  }
`);

const MembersQuery = graphql(`
  query Members($search: String) {
    members(search: $search) {
      userId
      name
      email
      role
      twoFactorEnabled
      lastSignInAt
      joinedAt
    }
  }
`);

const InvitationsQuery = graphql(`
  query Invitations {
    invitations {
      id
      email
      role
      invitedByName
      expiresAt
      expired
      resendCount
    }
  }
`);

const InviteMembersMutation = graphql(`
  mutation InviteMembers($input: InviteMembersInput!) {
    inviteMembers(input: $input) {
      invited
      alreadyMember
      alreadyInvited
    }
  }
`);

const ResendInvitationMutation = graphql(`
  mutation ResendInvitation($id: ID!) {
    resendInvitation(id: $id)
  }
`);

const RevokeInvitationMutation = graphql(`
  mutation RevokeInvitation($id: ID!) {
    revokeInvitation(id: $id)
  }
`);

const ChangeMemberRoleMutation = graphql(`
  mutation ChangeMemberRole($userId: ID!, $role: MemberRole!) {
    changeMemberRole(userId: $userId, role: $role) {
      userId
      role
    }
  }
`);

const RemoveMemberMutation = graphql(`
  mutation RemoveMember($userId: ID!, $handOverTo: ID!) {
    removeMember(userId: $userId, handOverTo: $handOverTo)
  }
`);

const LeaveOrganizationMutation = graphql(`
  mutation LeaveOrganization($handOverTo: ID) {
    leaveOrganization(handOverTo: $handOverTo)
  }
`);

const TransferOwnershipMutation = graphql(`
  mutation TransferOwnership($userId: ID!) {
    transferOwnership(userId: $userId)
  }
`);

const CreateOrganizationMutation = graphql(`
  mutation CreateOrganization($name: String!) {
    createOrganization(name: $name) {
      id
      name
      role
    }
  }
`);

const UpdateOrganizationSettingsMutation = graphql(`
  mutation UpdateOrganizationSettings($input: UpdateOrganizationSettingsInput!) {
    updateOrganizationSettings(input: $input) {
      id
      name
      brandColour
      settings {
        defaultExpiryDays
        remindersEnabled
        reminderIntervalDays
        requireTwoFactor
      }
    }
  }
`);

/** FRD-02 "API surface": the active organization, its members and invitations. */
@Injectable({ providedIn: 'root' })
export class OrganizationAdmin {
  private readonly gql = inject(GraphqlClient);

  async organization() {
    return (await this.gql.request(OrganizationQuery)).organization;
  }

  async members(search?: string) {
    return (await this.gql.request(MembersQuery, { search: search || null })).members;
  }

  async invitations() {
    return (await this.gql.request(InvitationsQuery)).invitations;
  }

  async invite(emails: string[], role: MemberRole) {
    return (await this.gql.request(InviteMembersMutation, { input: { emails, role } }))
      .inviteMembers;
  }

  async resendInvitation(id: string): Promise<void> {
    await this.gql.request(ResendInvitationMutation, { id });
  }

  async revokeInvitation(id: string): Promise<void> {
    await this.gql.request(RevokeInvitationMutation, { id });
  }

  async changeRole(userId: string, role: MemberRole): Promise<void> {
    await this.gql.request(ChangeMemberRoleMutation, { userId, role });
  }

  async remove(userId: string, handOverTo: string): Promise<void> {
    await this.gql.request(RemoveMemberMutation, { userId, handOverTo });
  }

  async leave(handOverTo: string | null): Promise<void> {
    await this.gql.request(LeaveOrganizationMutation, { handOverTo });
  }

  async transferOwnership(userId: string): Promise<void> {
    await this.gql.request(TransferOwnershipMutation, { userId });
  }

  async create(name: string) {
    return (await this.gql.request(CreateOrganizationMutation, { name })).createOrganization;
  }

  async updateSettings(input: UpdateOrganizationSettingsInput) {
    return (await this.gql.request(UpdateOrganizationSettingsMutation, { input }))
      .updateOrganizationSettings;
  }
}
