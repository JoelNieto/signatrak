import { inject, Injectable } from '@angular/core';
import { graphql } from '../gql';
import type {
  SavedSignaturesQuery as SavedSignaturesData,
  SaveSignatureInput,
} from '../gql/graphql';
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
      notificationPreferences {
        recipientSigned
        envelopeCompleted
        expiringSoon
      }
      smsAvailable
    }
  }
`);

const UpdateNotificationPreferencesMutation = graphql(`
  mutation UpdateNotificationPreferences($input: NotificationPreferencesInput!) {
    updateNotificationPreferences(input: $input) {
      id
      notificationPreferences {
        recipientSigned
        envelopeCompleted
        expiringSoon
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

const SavedSignaturesQuery = graphql(`
  query SavedSignatures {
    savedSignatures {
      signature {
        method
        imageUrl
      }
      initials {
        method
        imageUrl
      }
    }
  }
`);

const SaveSignatureMutation = graphql(`
  mutation SaveSignature($input: SaveSignatureInput!) {
    saveSignature(input: $input) {
      signature {
        method
        imageUrl
      }
      initials {
        method
        imageUrl
      }
    }
  }
`);

const DeleteSignatureMutation = graphql(`
  mutation DeleteSignature($kind: SignatureKind!) {
    deleteSignature(kind: $kind) {
      signature {
        method
        imageUrl
      }
      initials {
        method
        imageUrl
      }
    }
  }
`);

/** FR-01-051: the member's saved signature and initials, each with a short-lived image URL. */
export type SavedSignatures = SavedSignaturesData['savedSignatures'];

/** FR-01-050 and the account's own events (FRD-01 "Events and audit"). */
@Injectable({ providedIn: 'root' })
export class AccountProfile {
  private readonly gql = inject(GraphqlClient);
  private readonly session = inject(SessionState);

  async updateName(name: string): Promise<void> {
    const { updateProfile } = await this.gql.request(UpdateProfileMutation, { input: { name } });
    this.session.member.set(updateProfile);
  }

  /** FR-07-052: turn one member email on or off. */
  async setNotificationPreference(
    key: 'recipientSigned' | 'envelopeCompleted' | 'expiringSoon',
    on: boolean,
  ): Promise<void> {
    const { updateNotificationPreferences } = await this.gql.request(
      UpdateNotificationPreferencesMutation,
      { input: { [key]: on } },
    );
    const m = this.session.member();
    if (m) {
      this.session.member.set({
        ...m,
        notificationPreferences: updateNotificationPreferences.notificationPreferences,
      });
    }
  }

  /** FR-01-051. */
  async savedSignatures(): Promise<SavedSignatures> {
    return (await this.gql.request(SavedSignaturesQuery)).savedSignatures;
  }

  async saveSignature(input: SaveSignatureInput): Promise<SavedSignatures> {
    return (await this.gql.request(SaveSignatureMutation, { input })).saveSignature;
  }

  async deleteSignature(kind: SaveSignatureInput['kind']): Promise<SavedSignatures> {
    return (await this.gql.request(DeleteSignatureMutation, { kind })).deleteSignature;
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
