import { Injectable, Logger } from '@nestjs/common';
import type { EnvelopeRow, RecipientRow, Transaction } from '@signatrak/server/db';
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

/** Stand-in until FRD-06: logs the hand-off. */
@Injectable()
export class LoggingSealingQueue extends SealingQueue {
  private readonly logger = new Logger('Sealing');

  async enqueue(envelope: { organizationId: string; envelopeId: string }): Promise<void> {
    this.logger.log(`envelope ${envelope.envelopeId} completed; sealing pending (FRD-06)`);
  }
}
