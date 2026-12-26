import { DEFAULT_PHONE_COUNTRY_CODE } from './limits';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validates and lower-cases an email address (BR-03-06). Returns null if invalid. */
export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

/**
 * Normalizes a phone number to E.164 (BR-03-06). Numbers without a country
 * code get Panama's (+507). Returns null if the result is not a valid E.164 number.
 */
export function normalizePhone(
  input: string,
  defaultCountryCode: string = DEFAULT_PHONE_COUNTRY_CODE,
): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return null;
  let e164: string;
  if (trimmed.startsWith('+')) e164 = `+${digits}`;
  else if (trimmed.startsWith('00')) e164 = `+${digits.slice(2)}`;
  else e164 = `${defaultCountryCode}${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

/**
 * Whether two spellings are the same person's name: case, accents and spacing
 * don't count, any other difference does.
 */
export function isSameName(a: string, b: string): boolean {
  const plain = (name: string) =>
    name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
  return plain(a) === plain(b);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** True for RFC 9562 UUIDs (v1–v8), the format of every entity id. */
export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}
