import { describe, expect, it } from 'vitest';
import {
  API_KEY_PREFIX_LENGTH,
  API_KEY_SECRET_LENGTH,
  apiKeyInputProblem,
  formatApiKey,
  isValidIdempotencyKey,
  looksLikeApiKey,
  parseApiKey,
  rateLimitState,
  rateWindowStart,
  shouldTouchLastUsed,
  testEnvelopeCutoff,
  toBase62,
  metadataProblem,
  pageLimit,
  encodeCursor,
  decodeCursor,
} from './api';

const prefix = 'Ab3dE6gH';
const secret = 'x'.repeat(API_KEY_SECRET_LENGTH);

describe('API keys (FRD-08)', () => {
  it('FR-08-005: formats and parses stk_<mode>_<prefix>_<secret>', () => {
    const key = formatApiKey({ mode: 'live', prefix, secret });
    expect(key).toBe(`stk_live_${prefix}_${secret}`);
    expect(parseApiKey(key)).toEqual({ mode: 'live', prefix, secret });
    expect(parseApiKey(`stk_test_${prefix}_${secret}`)?.mode).toBe('test');
  });

  it('FR-08-005: rejects malformed keys', () => {
    expect(parseApiKey(`stk_prod_${prefix}_${secret}`)).toBeNull();
    expect(parseApiKey(`stk_live_${prefix}_${secret}x`)).toBeNull();
    expect(parseApiKey(`stk_live_short_${secret}`)).toBeNull();
    expect(parseApiKey('Bearer something')).toBeNull();
    expect(looksLikeApiKey('stk_live_whatever')).toBe(true);
    expect(looksLikeApiKey('eyJhbGciOi')).toBe(false);
  });

  it('FR-08-005: base62 of 32 bytes fills the secret length', () => {
    const max = toBase62(new Uint8Array(32).fill(255), API_KEY_SECRET_LENGTH);
    expect(max).toMatch(new RegExp(`^[0-9A-Za-z]{${API_KEY_SECRET_LENGTH}}$`));
    expect(toBase62(new Uint8Array(6), API_KEY_PREFIX_LENGTH)).toBe('00000000');
  });

  it('FR-08-001, D3: a key needs a name and at least one known scope', () => {
    expect(apiKeyInputProblem({ name: 'Recursos humanos', scopes: ['envelopes:read'] })).toBeNull();
    expect(apiKeyInputProblem({ name: '  ', scopes: ['envelopes:read'] })).toBe(
      'apiKeyNameInvalid',
    );
    expect(apiKeyInputProblem({ name: 'x'.repeat(61), scopes: ['envelopes:read'] })).toBe(
      'apiKeyNameInvalid',
    );
    expect(apiKeyInputProblem({ name: 'RR. HH.', scopes: [] })).toBe('apiKeyScopesRequired');
    expect(apiKeyInputProblem({ name: 'RR. HH.', scopes: ['admin'] })).toBe('apiKeyScopeUnknown');
  });

  it('FR-08-003: last used is written at most once a minute', () => {
    const now = new Date('2026-12-16T12:00:30Z');
    expect(shouldTouchLastUsed(null, now)).toBe(true);
    expect(shouldTouchLastUsed(new Date('2026-12-16T12:00:00Z'), now)).toBe(false);
    expect(shouldTouchLastUsed(new Date('2026-12-16T11:59:30Z'), now)).toBe(true);
  });
});

describe('rate limits (FR-08-065)', () => {
  it('counts in fixed one-minute windows', () => {
    const now = new Date('2026-12-16T12:00:45.500Z');
    expect(rateWindowStart(now).toISOString()).toBe('2026-12-16T12:00:00.000Z');
    expect(rateLimitState(120, 1, now)).toEqual({
      limit: 120,
      remaining: 119,
      resetSeconds: 15,
      exceeded: false,
    });
    expect(rateLimitState(120, 121, now)).toMatchObject({ remaining: 0, exceeded: true });
  });
});

describe('Idempotency-Key (FR-08-064)', () => {
  it('accepts printable ASCII up to 255 characters', () => {
    expect(isValidIdempotencyKey('pedido-123')).toBe(true);
    expect(isValidIdempotencyKey('a'.repeat(255))).toBe(true);
    expect(isValidIdempotencyKey('a'.repeat(256))).toBe(false);
    expect(isValidIdempotencyKey('')).toBe(false);
    expect(isValidIdempotencyKey('con espacio')).toBe(false);
  });
});

describe('metadata (FRD-08 "Envelope objects")', () => {
  it('accepts up to 20 string pairs within the limits', () => {
    expect(metadataProblem(undefined)).toBeNull();
    expect(metadataProblem({ empleado: 'E-123', 'rrhh.area': 'ventas' })).toBeNull();
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, 'v']));
    expect(metadataProblem(many)).toBe('metadataTooManyKeys');
    expect(metadataProblem({ ['x'.repeat(41)]: 'v' })).toBe('metadataKeyInvalid');
    expect(metadataProblem({ 'con espacio': 'v' })).toBe('metadataKeyInvalid');
    expect(metadataProblem({ k: 1 })).toBe('metadataValueInvalid');
    expect(metadataProblem({ k: 'v'.repeat(501) })).toBe('metadataValueInvalid');
    expect(metadataProblem(['a'])).toBe('metadataInvalid');
  });
});

describe('pagination (FR-08-061)', () => {
  it('limits pages to 1-100, default 25', () => {
    expect(pageLimit(undefined)).toBe(25);
    expect(pageLimit('10')).toBe(10);
    expect(pageLimit(500)).toBe(100);
    expect(pageLimit('x')).toBe(25);
  });

  it('cursors round-trip and reject garbage', () => {
    const c = {
      createdAt: new Date('2026-12-16T12:00:00.123Z'),
      id: '0b6f4a2e-1c3d-4e5f-8a9b-0c1d2e3f4a5b',
    };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    expect(encodeCursor(c)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor('nope')).toBeNull();
  });
});

describe('test envelope retention (BR-08-06)', () => {
  it('BR-08-06: test envelopes older than 30 days are due for deletion', () => {
    const now = new Date('2026-12-31T12:00:00Z');
    expect(testEnvelopeCutoff(now).toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });
});
