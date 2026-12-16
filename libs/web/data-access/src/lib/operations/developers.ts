import { inject, Injectable } from '@angular/core';
import { graphql } from '../gql';
import type { CreateApiKeyInput } from '../gql/graphql';
import { GraphqlClient } from '../graphql-client';

const ApiKeysQuery = graphql(`
  query ApiKeys {
    apiKeys {
      id
      name
      mode
      prefix
      scopes
      sendAs {
        userId
        name
        active
      }
      createdBy {
        userId
        name
      }
      createdAt
      lastUsedAt
      revokedAt
    }
  }
`);

const IntegrationEventsQuery = graphql(`
  query IntegrationEvents {
    integrationEvents {
      id
      type
      actorName
      ip
      subject
      occurredAt
    }
  }
`);

const CreateApiKeyMutation = graphql(`
  mutation CreateApiKey($input: CreateApiKeyInput!) {
    createApiKey(input: $input) {
      secret
      key {
        id
        prefix
      }
    }
  }
`);

const RenameApiKeyMutation = graphql(`
  mutation RenameApiKey($id: ID!, $name: String!) {
    renameApiKey(id: $id, name: $name) {
      id
      name
    }
  }
`);

const ChangeApiKeySendAsMutation = graphql(`
  mutation ChangeApiKeySendAs($id: ID!, $userId: ID!) {
    changeApiKeySendAs(id: $id, userId: $userId) {
      id
    }
  }
`);

const RevokeApiKeyMutation = graphql(`
  mutation RevokeApiKey($id: ID!) {
    revokeApiKey(id: $id) {
      id
      revokedAt
    }
  }
`);

/** FRD-08 "Organización > Desarrolladores": API keys and the integration log (Owner and Admins). */
@Injectable({ providedIn: 'root' })
export class DevelopersAdmin {
  private readonly gql = inject(GraphqlClient);

  async apiKeys() {
    return (await this.gql.request(ApiKeysQuery)).apiKeys;
  }

  async events() {
    return (await this.gql.request(IntegrationEventsQuery)).integrationEvents;
  }

  /** FR-08-002: the only time the full key comes back. */
  async createKey(input: CreateApiKeyInput) {
    return (await this.gql.request(CreateApiKeyMutation, { input })).createApiKey;
  }

  async renameKey(id: string, name: string): Promise<void> {
    await this.gql.request(RenameApiKeyMutation, { id, name });
  }

  async changeSendAs(id: string, userId: string): Promise<void> {
    await this.gql.request(ChangeApiKeySendAsMutation, { id, userId });
  }

  async revokeKey(id: string): Promise<void> {
    await this.gql.request(RevokeApiKeyMutation, { id });
  }
}
