import { BUSINESS_UTC_OFFSET_MINUTES, LIMITS } from './limits';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Expiry instant for an envelope sent at `sentAt` that expires `days` days later.
 * The envelope expires at the end of 23:59 America/Panama on its expiry date
 * (BR-03-10). Panama is fixed at UTC-05:00, so no DST handling is needed.
 */
export function computeExpiresAt(sentAt: Date, days: number): Date {
  if (!Number.isInteger(days) || days < LIMITS.minExpiryDays || days > LIMITS.maxExpiryDays) {
    throw new RangeError(
      `Expiry must be ${LIMITS.minExpiryDays}-${LIMITS.maxExpiryDays} days, got ${days}`,
    );
  }
  const offsetMs = BUSINESS_UTC_OFFSET_MINUTES * MINUTE_MS;
  // Shift into Panama wall-clock time, find that calendar day, add `days`.
  const local = new Date(sentAt.getTime() + offsetMs);
  const localMidnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const expiryLocalEnd = localMidnight + (days + 1) * DAY_MS - 1;
  // Back to UTC.
  return new Date(expiryLocalEnd - offsetMs);
}

export function isExpired(expiresAt: Date, now: Date = new Date()): boolean {
  return now.getTime() > expiresAt.getTime();
}
