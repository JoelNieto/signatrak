import { Inject, Injectable } from '@nestjs/common';
import {
  sealingJobs,
  type Database,
  type EnvelopeRow,
  type RecipientRow,
  type Transaction,
} from '@signatrak/server/db';
import { DATABASE } from './tokens';
import type { PublicEnvelope } from '@signatrak/shared/domain';
import type { EnvelopeNotification } from './notifier';

/**
 * Starts the routing turn of the signers due now (FR-03-013): links, Enviado,
 * `recipient.notified`, and their signing requests queued in `outbox`.
 * Implemented by the envelopes lib; the signing flow calls it after each
 * signature (FR-04-042) without depending on that lib.
 */
export abstract class RoutingTurns {
  abstract startTurn(
    tx: Transaction,
    envelope: EnvelopeRow,
    people: readonly RecipientRow[],
    outbox: EnvelopeNotification[],
  ): Promise<number>;
}

/**
 * Hands a completed envelope to sealing (FR-04-042, FRD-06). Called after the
 * completing transaction commits. Must be safe to call twice for one envelope.
 */
export abstract class SealingQueue {
  abstract enqueue(envelope: { organizationId: string; envelopeId: string }): Promise<void>;
}

/**
 * FR-06-040: one `sealing_jobs` row per envelope; the sealing scheduler picks it
 * up. Enqueueing again for the same envelope changes nothing.
 */
@Injectable()
export class DatabaseSealingQueue extends SealingQueue {
  constructor(@Inject(DATABASE) private readonly db: Database) {
    super();
  }

  async enqueue(envelope: { organizationId: string; envelopeId: string }): Promise<void> {
    await this.db
      .insert(sealingJobs)
      .values({ organizationId: envelope.organizationId, envelopeId: envelope.envelopeId })
      .onConflictDoNothing({ target: sealingJobs.envelopeId });
  }
}

/**
 * FR-08-043: the public envelope object a webhook carries, read without an
 * actor (the sender job runs for the organization). Implemented by the
 * envelopes lib; the webhook sender uses it without depending on that lib.
 */
export abstract class EnvelopeSnapshots {
  /** Null when the envelope no longer exists (a deleted draft or test envelope). */
  abstract snapshot(organizationId: string, envelopeId: string): Promise<PublicEnvelope | null>;
}
