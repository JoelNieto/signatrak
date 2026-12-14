import { inject, Injectable } from '@angular/core';
import { graphql } from '../gql';
import { GraphqlClient } from '../graphql-client';
import { SessionState } from '../session-state';

const UpdateProfileMutation = graphql(`
  mutation UpdateProfile($input: UpdateProfileInput!) {
    updateProfile(input: $input) {
      id
      name
      email
      twoFactorEnabled
      twoFactorRequired
      activeOrganizationId
      organizations {
        id
        name
        role
      }
    }
  }
`);

const SecurityEventsQuery = graphql(`
  query SecurityEvents {
    securityEvents {
      id
      type
      ip
      userAgent
      occurredAt
    }
  }
`);

/** FR-01-050 and the account's own events (FRD-01 "Events and audit"). */
@Injectable({ providedIn: 'root' })
export class AccountProfile {
  private readonly gql = inject(GraphqlClient);
  private readonly session = inject(SessionState);

  async updateName(name: string): Promise<void> {
    const { updateProfile } = await this.gql.request(UpdateProfileMutation, { input: { name } });
    this.session.member.set(updateProfile);
  }

  async securityEvents() {
    return (await this.gql.request(SecurityEventsQuery)).securityEvents;
  }

  /** After the second factor changes, the header and profile read it again. */
  setTwoFactor(enabled: boolean): void {
    const m = this.session.member();
    if (m) this.session.member.set({ ...m, twoFactorEnabled: enabled });
  }
}
