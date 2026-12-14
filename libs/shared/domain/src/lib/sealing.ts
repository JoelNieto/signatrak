/* FRD-06 rules for sealing and verification that do not depend on I/O. */

/** Crockford base32: no I, L, O or U, so codes are easy to read aloud and type. */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** BR-06-04: 12 characters of Crockford base32 (60 bits). */
export const VERIFICATION_CODE_LENGTH = 12;

/**
 * BR-06-04: a verification code from at least 8 random bytes (the caller
 * supplies them, from a CSPRNG). Never derived from IDs.
 */
export function verificationCodeFrom(random: Uint8Array): string {
  if (random.length < 8) throw new RangeError('need at least 8 random bytes');
  let bits = 0n;
  for (const byte of random.subarray(0, 8)) bits = (bits << 8n) | BigInt(byte);
  let code = '';
  for (let i = 0; i < VERIFICATION_CODE_LENGTH; i++) {
    code += CROCKFORD[Number(bits & 31n)];
    bits >>= 5n;
  }
  return code;
}

/**
 * BR-06-04: what a visitor typed, as stored: upper case, dashes and spaces
 * removed, and the letters Crockford reads as digits (O→0, I/L→1). Returns
 * null when it cannot be a code.
 */
export function normalizeSealVerificationCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== VERIFICATION_CODE_LENGTH) return null;
  return [...code].every((ch) => CROCKFORD.includes(ch)) ? code : null;
}

/** BR-06-04 display form: XXXX-XXXX-XXXX. */
export function formatVerificationCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/(.{4})(?=.)/g, '$1-');
}

/** FR-06-041: waits after the 1st, 2nd, 3rd and 4th failure; hourly after that. */
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
const HOURLY_MS = 60 * 60_000;
/** FR-06-041: a job keeps retrying for up to 24 hours. */
export const SEALING_RETRY_WINDOW_MS = 24 * 60 * 60_000;
/** FR-06-041: operations are alerted on the 3rd failure. */
export const SEALING_ALERT_AFTER_FAILURES = 3;

/** FR-06-041: when to try again after `failures` failed attempts (1 = the first failure). */
export function sealingRetryDelayMs(failures: number): number {
  return RETRY_DELAYS_MS[failures - 1] ?? HOURLY_MS;
}

/** Why a sealing attempt failed. Only `transient` problems are retried (BR-06-01, BR-06-02, BR-06-09). */
export type SealFailureReason =
  'transient' | 'document_changed' | 'audit_chain_broken' | 'seal_certificate_expired';

export interface SealFailureOutcome {
  /** `pending` to try again at `nextAttemptAt`; `failed` to stop. */
  status: 'pending' | 'failed';
  nextAttemptAt: Date | null;
  /** Alert operations now (FR-06-041, BR-06-01, BR-06-02). */
  alert: boolean;
}

/** FR-06-041: what happens after a failed attempt. */
export function afterSealFailure(input: {
  reason: SealFailureReason;
  /** Failed attempts so far, including this one. */
  failures: number;
  /** When the job was created. */
  createdAt: Date;
  now: Date;
}): SealFailureOutcome {
  if (input.reason !== 'transient') return { status: 'failed', nextAttemptAt: null, alert: true };
  const next = new Date(input.now.getTime() + sealingRetryDelayMs(input.failures));
  const windowEnds = input.createdAt.getTime() + SEALING_RETRY_WINDOW_MS;
  if (next.getTime() > windowEnds) return { status: 'failed', nextAttemptAt: null, alert: true };
  return {
    status: 'pending',
    nextAttemptAt: next,
    alert: input.failures === SEALING_ALERT_AFTER_FAILURES,
  };
}
