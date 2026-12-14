import { inject, Injectable } from '@angular/core';
import { graphql } from '../gql';
import type { MemberRole, UpdateOrganizationSettingsInput } from '../gql/graphql';
import { DATA_ACCESS_CONFIG } from '../config';
import { RestError } from '../errors';
import { GraphqlClient } from '../graphql-client';

const OrganizationQuery = graphql(`
  query Organization {
    organization {
      id
      name
      brandColour
      logoUrl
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
      logoUrl
      settings {
        defaultExpiryDays
        remindersEnabled
        reminderIntervalDays
        requireTwoFactor
      }
    }
  }
`);

const UpdateBrandingMutation = graphql(`
  mutation UpdateBranding($colour: String) {
    updateBranding(colour: $colour) {
      id
      brandColour
      logoUrl
    }
  }
`);

/** FRD-02 "API surface": the active organization, its members and invitations. */
@Injectable({ providedIn: 'root' })
export class OrganizationAdmin {
  private readonly gql = inject(GraphqlClient);
  private readonly config = inject(DATA_ACCESS_CONFIG);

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

  /** FR-02-031: null goes back to the SignaTrak colour. */
  async updateBranding(colour: string | null) {
    return (await this.gql.request(UpdateBrandingMutation, { colour })).updateBranding;
  }

  /** FR-02-030: PNG or JPEG, re-encoded by the server (BR-02-09). */
  async uploadLogo(file: Blob): Promise<string | null> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return this.logoCall('POST', { image: btoa(binary) });
  }

  async removeLogo(): Promise<void> {
    await this.logoCall('DELETE');
  }

  private async logoCall(method: string, body?: unknown): Promise<string | null> {
    const res = await fetch(`${this.config.restUrl}/organization/logo`, {
      method,
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { logoUrl?: string | null };
    if (!res.ok)
      throw new RestError(res.status, json as ConstructorParameters<typeof RestError>[1]);
    return json.logoUrl ?? null;
  }
}
