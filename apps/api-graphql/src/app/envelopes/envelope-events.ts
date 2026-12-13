import { Injectable } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';

export const ENVELOPE_UPDATED = 'envelopeUpdated';

export interface EnvelopeUpdatedEvent {
  organizationId: string;
  envelopeId: string;
}

/**
 * In-process pub/sub for live status (FR-03-051).
 * TODO: switch to Postgres LISTEN/NOTIFY or Redis when the API runs on more than one instance.
 */
@Injectable()
export class EnvelopeEvents {
  readonly pubSub = new PubSub();

  publishUpdated(event: EnvelopeUpdatedEvent): Promise<void> {
    return this.pubSub.publish(ENVELOPE_UPDATED, event);
  }
}
