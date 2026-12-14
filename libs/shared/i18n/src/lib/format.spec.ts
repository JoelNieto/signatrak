import { describe, expect, it } from 'vitest';
import { formatDateTime, formatLongDateTime } from './format';

describe('format', () => {
  it('XR-02: dd/mm/aaaa HH:mm in America/Panama', () => {
    expect(formatDateTime('2026-12-16T04:59:00Z')).toBe('15/12/2026 23:59');
  });

  it('BR-07-09: the date written out for emails, in America/Panama', () => {
    expect(formatLongDateTime('2026-12-16T04:59:00Z')).toBe('15 de diciembre de 2026, 23:59');
    expect(formatLongDateTime(new Date('2027-01-01T15:05:00Z'))).toBe('1 de enero de 2027, 10:05');
  });
});
