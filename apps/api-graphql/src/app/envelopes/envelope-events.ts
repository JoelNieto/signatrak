import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';
import { Client } from 'pg';
import { SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import {
  ENVELOPE_UPDATED_CHANNEL,
  NOTIFICATIONS_UPDATED_CHANNEL,
  type EnvelopeUpdatedPayload,
  type NotificationsUpdatedPayload,
} from '@signatrak/server/db';

export const ENVELOPE_UPDATED = 'envelopeUpdated';
/** FR-07-050: a member's bell changed (new item, items read). */
export const NOTIFICATIONS_UPDATED = 'notificationsUpdated';
export type NotificationsUpdatedEvent = NotificationsUpdatedPayload;

export type EnvelopeUpdatedEvent = EnvelopeUpdatedPayload;

const RECONNECT_MS = 5_000;

/**
 * Live status (FR-03-051). Mutations in this process publish directly; changes
 * made elsewhere (the signer ceremony in the REST API, FRD-04) arrive through
 * Postgres LISTEN on `envelope_updated`, which also works across instances.
 * The bell's count (FR-07-050) arrives the same way on `notifications_updated`.
 */
@Injectable()
export class EnvelopeEvents implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly pubSub = new PubSub();
  private readonly logger = new Logger(EnvelopeEvents.name);
  private client: Client | null = null;
  private stopped = false;

  constructor(@Inject(SERVER_ENV) private readonly env: Pick<ServerEnv, 'DATABASE_URL'>) {}

  publishUpdated(event: EnvelopeUpdatedEvent): Promise<void> {
    return this.pubSub.publish(ENVELOPE_UPDATED, event);
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.listen();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    await this.client?.end().catch(() => undefined);
  }

  private async listen(): Promise<void> {
    if (this.stopped) return;
    const client = new Client({ connectionString: this.env.DATABASE_URL });
    client.on('notification', (msg) => {
      if (msg.channel === NOTIFICATIONS_UPDATED_CHANNEL && msg.payload) {
        try {
          const { organizationId, userId } = JSON.parse(msg.payload) as NotificationsUpdatedPayload;
          if (organizationId && userId) {
            void this.pubSub.publish(NOTIFICATIONS_UPDATED, { organizationId, userId });
          }
        } catch {
          this.logger.warn('Ignored a malformed notifications_updated notification');
        }
        return;
      }
      if (msg.channel !== ENVELOPE_UPDATED_CHANNEL || !msg.payload) return;
      try {
        const { organizationId, envelopeId } = JSON.parse(msg.payload) as EnvelopeUpdatedPayload;
        if (organizationId && envelopeId) void this.publishUpdated({ organizationId, envelopeId });
      } catch {
        this.logger.warn('Ignored a malformed envelope_updated notification');
      }
    });
    client.on('error', (error) => {
      this.logger.warn(`Live status listener lost its connection: ${error.message}`);
      this.retry(client);
    });
    try {
      await client.connect();
      await client.query(`LISTEN ${ENVELOPE_UPDATED_CHANNEL}`);
      await client.query(`LISTEN ${NOTIFICATIONS_UPDATED_CHANNEL}`);
      this.client = client;
    } catch (error) {
      this.logger.warn(`Live status listener could not connect: ${String(error)}`);
      this.retry(client);
    }
  }

  private retry(client: Client): void {
    if (this.client === client) this.client = null;
    void client.end().catch(() => undefined);
    if (!this.stopped) setTimeout(() => void this.listen(), RECONNECT_MS).unref();
  }
}
