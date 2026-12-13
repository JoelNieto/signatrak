import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical-json';

/** Who caused an audit event. Signers act through their link, never an account. */
export type AuditActor =
  | { kind: 'member'; userId: string; name?: string; email?: string }
  | { kind: 'signer'; recipientId: string; name: string; email: string }
  | { kind: 'api'; apiKeyId: string }
  | { kind: 'system' };

export interface AuditEventContent {
  envelopeId: string;
  type: string;
  actor: AuditActor;
  occurredAt: Date;
  ip?: string | null;
  userAgent?: string | null;
  payload: Record<string, unknown>;
}

export interface ChainedEvent extends AuditEventContent {
  previousHash: string | null;
  hash: string;
}

/**
 * SHA-256 over the event and the previous event's hash (XR-05, FRD-06). Changing,
 * removing or reordering any event breaks every hash after it.
 */
export function hashAuditEvent(event: AuditEventContent, previousHash: string | null): string {
  return createHash('sha256')
    .update(
      canonicalJson({
        previousHash,
        envelopeId: event.envelopeId,
        type: event.type,
        actor: event.actor,
        occurredAt: event.occurredAt.toISOString(),
        ip: event.ip ?? null,
        userAgent: event.userAgent ?? null,
        payload: event.payload,
      }),
    )
    .digest('hex');
}

export type ChainCheck = { valid: true } | { valid: false; brokenAt: number; reason: string };

/** Verifies an envelope's events in order. Used for the certificate and verification page (FRD-06). */
export function verifyAuditChain(events: readonly ChainedEvent[]): ChainCheck {
  let previous: string | null = null;
  for (const [i, event] of events.entries()) {
    if (event.previousHash !== previous) {
      return { valid: false, brokenAt: i, reason: 'previousHash does not match the prior event' };
    }
    if (hashAuditEvent(event, previous) !== event.hash) {
      return { valid: false, brokenAt: i, reason: 'hash does not match the event content' };
    }
    previous = event.hash;
  }
  return { valid: true };
}
