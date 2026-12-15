import { describe, expect, it } from 'vitest';
import { completedCopyOpenUntil, isCompletedCopyOpen } from './completed-copy';

const sealedAt = new Date('2026-12-15T03:16:00Z');
const days = (n: number) => new Date(sealedAt.getTime() + n * 86_400_000);

describe('FR-07-031: the completed copy link', () => {
  it('FR-07-031: is open from sealing for 30 days', () => {
    expect(isCompletedCopyOpen(sealedAt, sealedAt)).toBe(true);
    expect(isCompletedCopyOpen(sealedAt, days(29.9))).toBe(true);
  });

  it('FR-07-031: closes at 30 days, when a code is needed again (FR-06-051)', () => {
    expect(isCompletedCopyOpen(sealedAt, days(30))).toBe(false);
    expect(isCompletedCopyOpen(sealedAt, days(45))).toBe(false);
  });

  it('FR-07-031: says until when it is open', () => {
    expect(completedCopyOpenUntil(sealedAt).toISOString()).toBe('2027-01-14T03:16:00.000Z');
  });
});
