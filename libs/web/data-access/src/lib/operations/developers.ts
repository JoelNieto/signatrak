import { inject, Injectable } from '@angular/core';
import { graphql } from '../gql';
import type { CreateApiKeyInput, WebhookInput } from '../gql/graphql';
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

const WebhooksQuery = graphql(`
  query Webhooks {
    webhooks {
      id
      url
      description
      events
      modes
      status
      failingSince
      lastSuccessAt
      disabledAt
      previousSecretExpiresAt
      createdAt
    }
  }
`);

const WebhookDeliveriesQuery = graphql(`
  query WebhookDeliveries($webhookId: ID!, $cursor: String) {
    webhookDeliveries(webhookId: $webhookId, limit: 25, cursor: $cursor) {
      nextCursor
      items {
        id
        eventId
        type
        livemode
        status
        attempts
        lastStatus
        lastError
        lastDurationMs
        nextAttemptAt
        deliveredAt
        createdAt
      }
    }
  }
`);

const CreateWebhookMutation = graphql(`
  mutation CreateWebhook($input: WebhookInput!) {
    createWebhook(input: $input) {
      secret
      webhook {
        id
      }
    }
  }
`);

const UpdateWebhookMutation = graphql(`
  mutation UpdateWebhook($id: ID!, $input: WebhookInput!) {
    updateWebhook(id: $id, input: $input) {
      id
    }
  }
`);

const SetWebhookActiveMutation = graphql(`
  mutation SetWebhookActive($id: ID!, $active: Boolean!) {
    setWebhookActive(id: $id, active: $active) {
      id
      status
    }
  }
`);

const DeleteWebhookMutation = graphql(`
  mutation DeleteWebhook($id: ID!) {
    deleteWebhook(id: $id)
  }
`);

const RotateWebhookSecretMutation = graphql(`
  mutation RotateWebhookSecret($id: ID!) {
    rotateWebhookSecret(id: $id) {
      secret
      webhook {
        id
      }
    }
  }
`);

const TestWebhookMutation = graphql(`
  mutation TestWebhook($id: ID!) {
    testWebhook(id: $id) {
      id
    }
  }
`);

const ReplayWebhookDeliveryMutation = graphql(`
  mutation ReplayWebhookDelivery($webhookId: ID!, $deliveryId: ID!) {
    replayWebhookDelivery(webhookId: $webhookId, deliveryId: $deliveryId) {
      id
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

  async webhooks() {
    return (await this.gql.request(WebhooksQuery)).webhooks;
  }

  async deliveries(webhookId: string, cursor: string | null = null) {
    return (await this.gql.request(WebhookDeliveriesQuery, { webhookId, cursor }))
      .webhookDeliveries;
  }

  /** FR-08-041: the only time the secret comes back. */
  async createWebhook(input: WebhookInput) {
    return (await this.gql.request(CreateWebhookMutation, { input })).createWebhook;
  }

  async updateWebhook(id: string, input: WebhookInput): Promise<void> {
    await this.gql.request(UpdateWebhookMutation, { id, input });
  }

  async setWebhookActive(id: string, active: boolean): Promise<void> {
    await this.gql.request(SetWebhookActiveMutation, { id, active });
  }

  async deleteWebhook(id: string): Promise<void> {
    await this.gql.request(DeleteWebhookMutation, { id });
  }

  async rotateWebhookSecret(id: string) {
    return (await this.gql.request(RotateWebhookSecretMutation, { id })).rotateWebhookSecret;
  }

  async testWebhook(id: string): Promise<void> {
    await this.gql.request(TestWebhookMutation, { id });
  }

  async replayDelivery(webhookId: string, deliveryId: string): Promise<void> {
    await this.gql.request(ReplayWebhookDeliveryMutation, { webhookId, deliveryId });
  }
}
