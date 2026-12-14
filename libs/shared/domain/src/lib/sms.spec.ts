import { describe, expect, it } from 'vitest';
import { fitsOneSmsSegment, gsmLength, smsCodeBlock } from './sms';

describe('FR-07-040: one SMS segment', () => {
  it('counts GSM characters, extended ones as two', () => {
    expect(gsmLength('Código 123456')).toBeNull(); // ó is not GSM 7-bit
    expect(gsmLength('su código')).toBeNull();
    expect(gsmLength('Codigo é 1')).toBe(10);
    expect(gsmLength('€')).toBe(2);
  });

  it('fits at most 160 GSM characters', () => {
    expect(fitsOneSmsSegment('a'.repeat(160))).toBe(true);
    expect(fitsOneSmsSegment('a'.repeat(161))).toBe(false);
    expect(fitsOneSmsSegment('ó')).toBe(false);
  });
});

describe('BR-07-07: SMS code limits', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

  it('allows 3 per recipient per hour', () => {
    expect(smsCodeBlock([minutesAgo(50), minutesAgo(20)], [], now)).toBeNull();
    expect(smsCodeBlock([minutesAgo(50), minutesAgo(20), minutesAgo(5)], [], now)).toEqual({
      reason: 'codeHourlyLimit',
      retryAfterMs: 10 * 60_000,
    });
    expect(smsCodeBlock([minutesAgo(70), minutesAgo(20), minutesAgo(5)], [], now)).toBeNull();
  });

  it('allows 50 per organization per day', () => {
    const day = Array.from({ length: 50 }, (_, i) => minutesAgo(10 + i));
    expect(smsCodeBlock([], day.slice(1), now)).toBeNull();
    expect(smsCodeBlock([], day, now)).toEqual({
      reason: 'smsDailyLimit',
      retryAfterMs: (24 * 60 - 59) * 60_000,
    });
  });
});
