import { describe, expect, it } from 'vitest';
import {
  afterSealFailure,
  formatVerificationCode,
  normalizeSealVerificationCode,
  sealingRetryDelayMs,
  verificationCodeFrom,
} from './sealing';

describe('verification code (BR-06-04)', () => {
  it('BR-06-04: is 12 Crockford base32 characters from random bytes', () => {
    const code = verificationCodeFrom(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]));
    expect(code).toMatch(/^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{12}$/);
    expect(verificationCodeFrom(new Uint8Array(8).fill(255))).not.toBe(code);
  });

  it('BR-06-04: refuses too little randomness', () => {
    expect(() => verificationCodeFrom(new Uint8Array(7))).toThrow(RangeError);
  });

  it('BR-06-04: is shown as XXXX-XXXX-XXXX', () => {
    expect(formatVerificationCode('7k3m9q2xj4wd')).toBe('7K3M-9Q2X-J4WD');
  });

  it('BR-06-04: accepts what a visitor types, case-insensitive, with dashes and look-alikes', () => {
    expect(normalizeSealVerificationCode('7k3m-9q2x-j4wd')).toBe('7K3M9Q2XJ4WD');
    expect(normalizeSealVerificationCode(' 7K3M 9Q2X J4WD ')).toBe('7K3M9Q2XJ4WD');
    expect(normalizeSealVerificationCode('OIL0-0000-0000')).toBe('011000000000');
    expect(normalizeSealVerificationCode('7K3M-9Q2X')).toBeNull();
    expect(normalizeSealVerificationCode('7K3M-9Q2X-J4WU')).toBeNull(); // U is not Crockford
  });
});

describe('sealing retries (FR-06-041)', () => {
  const createdAt = new Date('2026-12-13T00:00:00Z');

  it('FR-06-041: backs off 1, 5, 15 and 60 minutes, then hourly', () => {
    expect([1, 2, 3, 4, 5, 9].map(sealingRetryDelayMs)).toEqual([
      60_000, 300_000, 900_000, 3_600_000, 3_600_000, 3_600_000,
    ]);
  });

  it('FR-06-041: retries a transient failure and alerts on the 3rd', () => {
    const now = new Date('2026-12-13T00:30:00Z');
    expect(afterSealFailure({ reason: 'transient', failures: 1, createdAt, now })).toEqual({
      status: 'pending',
      nextAttemptAt: new Date('2026-12-13T00:31:00Z'),
      alert: false,
    });
    expect(afterSealFailure({ reason: 'transient', failures: 3, createdAt, now }).alert).toBe(true);
    expect(afterSealFailure({ reason: 'transient', failures: 4, createdAt, now }).alert).toBe(
      false,
    );
  });

  it('FR-06-041: gives up after 24 hours', () => {
    const now = new Date('2026-12-13T23:30:00Z');
    expect(afterSealFailure({ reason: 'transient', failures: 20, createdAt, now })).toEqual({
      status: 'failed',
      nextAttemptAt: null,
      alert: true,
    });
  });

  it('BR-06-01, BR-06-02, BR-06-09: does not retry a changed document, a broken chain or an expired seal', () => {
    for (const reason of [
      'document_changed',
      'audit_chain_broken',
      'seal_certificate_expired',
    ] as const) {
      expect(afterSealFailure({ reason, failures: 1, createdAt, now: createdAt })).toEqual({
        status: 'failed',
        nextAttemptAt: null,
        alert: true,
      });
    }
  });
});
