import type { EnvelopeStatus, RecipientStatus, RecipientType } from './enums';
import { TERMINAL_ENVELOPE_STATUSES } from './enums';

export interface RecipientStatusInput {
  type: RecipientType;
  status: RecipientStatus;
}

/**
 * Derives the envelope status from its signers (FRD-00, FRD-03 "States and transitions").
 *
 * - Draft and terminal states are kept as they are: Anulado and Vencido are set
 *   by the sender or the clock, never derived.
 * - Rechazado as soon as one signer declines.
 * - Firmado once every signer has signed.
 * - Visto once any signer has viewed (or signed).
 * - Otherwise Enviado.
 */
export function deriveEnvelopeStatus(
  current: EnvelopeStatus,
  recipients: readonly RecipientStatusInput[],
): EnvelopeStatus {
  if (current === 'draft' || isTerminalEnvelopeStatus(current)) {
    return current;
  }
  const signers = recipients.filter((r) => r.type === 'signer');
  if (signers.some((s) => s.status === 'declined')) return 'declined';
  if (signers.length > 0 && signers.every((s) => s.status === 'signed')) {
    return 'completed';
  }
  if (signers.some((s) => s.status === 'viewed' || s.status === 'signed')) {
    return 'viewed';
  }
  return 'sent';
}

export function isTerminalEnvelopeStatus(status: EnvelopeStatus): boolean {
  return TERMINAL_ENVELOPE_STATUSES.includes(status);
}
