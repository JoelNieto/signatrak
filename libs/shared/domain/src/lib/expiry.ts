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

/** The Panama calendar date (YYYY-MM-DD) of an instant. */
export function panamaDate(instant: Date): string {
  const local = new Date(instant.getTime() + BUSINESS_UTC_OFFSET_MINUTES * MINUTE_MS);
  return local.toISOString().slice(0, 10);
}

/** End of 23:59 America/Panama on a calendar date (YYYY-MM-DD), as a UTC instant. */
export function endOfPanamaDay(date: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new RangeError(`Expected YYYY-MM-DD, got ${date}`);
  const [, y, m, d] = match.map(Number);
  const localMidnight = Date.UTC(y, m - 1, d);
  if (new Date(localMidnight).getUTCDate() !== d) throw new RangeError(`Invalid date ${date}`);
  return new Date(localMidnight + DAY_MS - 1 - BUSINESS_UTC_OFFSET_MINUTES * MINUTE_MS);
}

/**
 * A new expiry date for a pending envelope (FR-03-054): later than the current
 * one and within the 120-day maximum counted from today.
 */
export function validateExpiryExtension(
  currentExpiresAt: Date,
  newDate: string,
  now: Date = new Date(),
): 'notLater' | 'tooFar' | null {
  const next = endOfPanamaDay(newDate);
  if (next.getTime() <= currentExpiresAt.getTime()) return 'notLater';
  if (next.getTime() > computeExpiresAt(now, LIMITS.maxExpiryDays).getTime()) return 'tooFar';
  return null;
}
