import { LIMITS } from './limits';

const DAY_MS = 86_400_000;

/** FR-07-031: until when the completed email's link opens the copy without a code. */
export function completedCopyOpenUntil(sealedAt: Date): Date {
  return new Date(sealedAt.getTime() + LIMITS.completedCopyLinkDays * DAY_MS);
}

/**
 * FR-07-031: the link opens the completed copy for 30 days after sealing.
 * Afterwards the signer downloads with a new code instead (FR-06-051).
 */
export function isCompletedCopyOpen(sealedAt: Date, now: Date): boolean {
  return now.getTime() < completedCopyOpenUntil(sealedAt).getTime();
}
