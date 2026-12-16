import { isUuid } from './contact';

/**
 * FRD-08 public API rules that do not need a database: key format, scopes,
 * modes, rate limits and Idempotency-Key validation.
 */

/** FR-08-001, D4: a key works only in its mode; test and live data never mix. */
export const API_KEY_MODES = ['test', 'live'] as const;
export type ApiKeyMode = (typeof API_KEY_MODES)[number];

/** D3: the four scopes. A key needs at least one (FR-08-001). */
export const API_SCOPES = [
  'templates:read',
  'envelopes:read',
  'envelopes:write',
  'webhooks:manage',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export function isApiScope(value: string): value is ApiScope {
  return (API_SCOPES as readonly string[]).includes(value);
}

/** FR-08-001: the name an Admin gives a key. */
export const API_KEY_NAME_MAX = 60;
/** FR-08-002: public part shown in the list. */
export const API_KEY_PREFIX_LENGTH = 8;
/** FR-08-005: 32 random bytes in base62 is 43 characters. */
export const API_KEY_SECRET_LENGTH = 43;
/** Keys per organization, live and test together. */
export const API_KEYS_PER_ORGANIZATION = 25;

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Base62 of `bytes`, left-padded to `length` (FR-08-005). */
export function toBase62(bytes: Uint8Array, length: number): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = '';
  while (n > 0n) {
    out = BASE62[Number(n % 62n)] + out;
    n /= 62n;
  }
  return out.padStart(length, '0').slice(-length);
}

export interface ParsedApiKey {
  mode: ApiKeyMode;
  prefix: string;
  secret: string;
}

/** FR-08-005: `stk_<mode>_<prefix>_<secret>`. */
export function formatApiKey(key: ParsedApiKey): string {
  return `stk_${key.mode}_${key.prefix}_${key.secret}`;
}

const KEY_PATTERN = new RegExp(
  `^stk_(test|live)_([0-9A-Za-z]{${API_KEY_PREFIX_LENGTH}})_([0-9A-Za-z]{${API_KEY_SECRET_LENGTH}})$`,
);

/** FR-08-005: null for anything that is not a well-formed key. */
export function parseApiKey(value: string): ParsedApiKey | null {
  const m = KEY_PATTERN.exec(value.trim());
  if (!m) return null;
  return { mode: m[1] as ApiKeyMode, prefix: m[2], secret: m[3] };
}

/** True when the Authorization header carries a SignaTrak key rather than anything else. */
export function looksLikeApiKey(value: string): boolean {
  return /^stk_(test|live)_/.test(value.trim());
}

/** FR-08-001, D3: names and scopes a new key must have. Returns the reason code, or null. */
export function apiKeyInputProblem(input: {
  name: string;
  scopes: readonly string[];
}): string | null {
  const name = input.name.trim();
  if (!name || name.length > API_KEY_NAME_MAX) return 'apiKeyNameInvalid';
  if (input.scopes.length === 0) return 'apiKeyScopesRequired';
  if (!input.scopes.every(isApiScope)) return 'apiKeyScopeUnknown';
  if (new Set(input.scopes).size !== input.scopes.length) return 'apiKeyScopeUnknown';
  return null;
}

/** FR-08-003: `lastUsedAt` is written at most once a minute. */
export const API_KEY_LAST_USED_RESOLUTION_MS = 60_000;

export function shouldTouchLastUsed(lastUsedAt: Date | null, now: Date): boolean {
  return !lastUsedAt || now.getTime() - lastUsedAt.getTime() >= API_KEY_LAST_USED_RESOLUTION_MS;
}

/** FR-08-065, D10: per-key limits per one-minute window. */
export const API_RATE_LIMITS = {
  requests: { test: 120, live: 120 },
  creations: { test: 10, live: 20 },
} as const;
export type ApiRateBucket = keyof typeof API_RATE_LIMITS;
export const API_RATE_WINDOW_MS = 60_000;

/** Start of the fixed one-minute window `now` falls in. */
export function rateWindowStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / API_RATE_WINDOW_MS) * API_RATE_WINDOW_MS);
}

/** FR-08-065: what the RateLimit-* headers say after this request was counted. */
export function rateLimitState(
  limit: number,
  count: number,
  now: Date,
): { limit: number; remaining: number; resetSeconds: number; exceeded: boolean } {
  const reset = rateWindowStart(now).getTime() + API_RATE_WINDOW_MS;
  return {
    limit,
    remaining: Math.max(0, limit - count),
    resetSeconds: Math.max(1, Math.ceil((reset - now.getTime()) / 1000)),
    exceeded: count > limit,
  };
}

/** FR-08-064: Idempotency-Key header rules. */
export const IDEMPOTENCY_KEY_MAX = 255;
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export function isValidIdempotencyKey(value: string): boolean {
  return value.length > 0 && value.length <= IDEMPOTENCY_KEY_MAX && /^[\x21-\x7e]+$/.test(value);
}

/** FRD-08 "Envelope objects": up to 20 string pairs, keys up to 40 characters, values up to 500. */
export const METADATA_MAX_KEYS = 20;
export const METADATA_KEY_MAX = 40;
export const METADATA_VALUE_MAX = 500;

/** The reason code for metadata that breaks the limits, or null. */
export function metadataProblem(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return 'metadataInvalid';
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > METADATA_MAX_KEYS) return 'metadataTooManyKeys';
  for (const [k, v] of entries) {
    if (!k || k.length > METADATA_KEY_MAX || !/^[A-Za-z0-9_.-]+$/.test(k))
      return 'metadataKeyInvalid';
    if (typeof v !== 'string' || v.length > METADATA_VALUE_MAX) return 'metadataValueInvalid';
  }
  return null;
}

/** FR-08-061: list page size. */
export const API_PAGE_DEFAULT = 25;
export const API_PAGE_MAX = 100;

export function pageLimit(value: unknown): number {
  const n = Number(value ?? API_PAGE_DEFAULT);
  if (!Number.isInteger(n) || n < 1) return API_PAGE_DEFAULT;
  return Math.min(n, API_PAGE_MAX);
}

export interface ListCursor {
  createdAt: Date;
  id: string;
}

/** FR-08-061: opaque to clients; creation time then id, newest first. */
export function encodeCursor(cursor: ListCursor): string {
  const raw = `${cursor.createdAt.toISOString()}|${cursor.id}`;
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeCursor(value: string): ListCursor | null {
  try {
    const [iso, id] = atob(value.replace(/-/g, '+').replace(/_/g, '/')).split('|');
    const createdAt = new Date(iso);
    if (!id || Number.isNaN(createdAt.getTime())) return null;
    if (!isUuid(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

/** BR-08-06: test envelopes are deleted with their files this long after creation. */
export const TEST_ENVELOPE_RETENTION_DAYS = 30;

/** BR-08-06: the moment before which a test envelope's creation makes it due for deletion. */
export function testEnvelopeCutoff(now: Date): Date {
  return new Date(now.getTime() - TEST_ENVELOPE_RETENTION_DAYS * 86_400_000);
}
