import { describe, expect, it } from 'vitest';
import { isSameName, normalizeEmail, normalizePhone } from './contact';

describe('normalizeEmail', () => {
  it('trims and lower-cases', () => {
    expect(normalizeEmail('  Maria.Perez@Ejemplo.COM ')).toBe('maria.perez@ejemplo.com');
  });
  it('rejects malformed addresses', () => {
    expect(normalizeEmail('maria@')).toBeNull();
    expect(normalizeEmail('maria perez@ejemplo.com')).toBeNull();
  });
});

describe('normalizePhone', () => {
  it('defaults to +507', () => {
    expect(normalizePhone('6123-4567')).toBe('+50761234567');
  });
  it('keeps explicit country codes', () => {
    expect(normalizePhone('+1 (305) 555-0100')).toBe('+13055550100');
    expect(normalizePhone('00507 6123 4567')).toBe('+50761234567');
  });
  it('rejects empty or too short numbers', () => {
    expect(normalizePhone('')).toBeNull();
    expect(normalizePhone('+12')).toBeNull();
  });
});

import { isUuid } from './contact';

describe('isUuid', () => {
  it('accepts entity ids and rejects anything else', () => {
    expect(isUuid('00000000-0000-4000-8000-000000000101')).toBe(true);
    expect(isUuid('u')).toBe(false);
    expect(isUuid("1' or '1'='1")).toBe(false);
  });
});

describe('isSameName', () => {
  it('ignores case, accents and spacing, and nothing else', () => {
    expect(isSameName('José  Pérez ', 'jose perez')).toBe(true);
    expect(isSameName('José Pérez', 'José Pérez Ruiz')).toBe(false);
    expect(isSameName('Ana Díaz', 'Beto Díaz')).toBe(false);
    expect(isSameName('Ana', '')).toBe(false);
  });
});
