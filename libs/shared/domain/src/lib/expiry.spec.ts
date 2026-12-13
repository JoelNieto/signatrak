import { describe, expect, it } from 'vitest';
import { computeExpiresAt, isExpired } from './expiry';

describe('computeExpiresAt', () => {
  it('expires at the end of 23:59 Panama time on the expiry date (BR-03-10)', () => {
    // 12 Dec 2026 10:00 in Panama = 15:00 UTC
    const sentAt = new Date('2026-12-12T15:00:00Z');
    // 30 days later: 11 Jan 2027 23:59:59.999 Panama = 12 Jan 2027 04:59:59.999 UTC
    expect(computeExpiresAt(sentAt, 30).toISOString()).toBe('2027-01-12T04:59:59.999Z');
  });

  it('uses the Panama calendar day, not the UTC one', () => {
    // 13 Dec 02:00 UTC is still 12 Dec 21:00 in Panama
    const sentAt = new Date('2026-12-13T02:00:00Z');
    expect(computeExpiresAt(sentAt, 1).toISOString()).toBe('2026-12-14T04:59:59.999Z');
  });

  it('rejects out-of-range expiry (FR-03-031)', () => {
    expect(() => computeExpiresAt(new Date(), 0)).toThrow(RangeError);
    expect(() => computeExpiresAt(new Date(), 121)).toThrow(RangeError);
  });

  it('AC-03-12: is expired once the clock passes 23:59', () => {
    const expiresAt = new Date('2026-12-14T04:59:59.999Z');
    expect(isExpired(expiresAt, new Date('2026-12-14T04:59:00Z'))).toBe(false);
    expect(isExpired(expiresAt, new Date('2026-12-14T05:00:00Z'))).toBe(true);
  });
});
