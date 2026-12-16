/* ───────────── In-app notifications and email preferences (FR-07-050..053) ───────────── */

/** FR-07-052: the member emails that can be turned off, all on by default. */
export const NOTIFICATION_PREFERENCE_KEYS = [
  'recipientSigned',
  'envelopeCompleted',
  'expiringSoon',
] as const;
export type NotificationPreferenceKey = (typeof NOTIFICATION_PREFERENCE_KEYS)[number];
export type NotificationPreferences = Record<NotificationPreferenceKey, boolean>;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  recipientSigned: true,
  envelopeCompleted: true,
  expiringSoon: true,
};

/** Reads stored preferences; anything missing or malformed counts as on (FR-07-052). */
export function notificationPreferencesOf(stored: unknown): NotificationPreferences {
  const value = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const result = { ...DEFAULT_NOTIFICATION_PREFERENCES };
  for (const key of NOTIFICATION_PREFERENCE_KEYS) {
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  return result;
}

/** The kinds of notification that reach the bell (FR-07-050). */
export const IN_APP_NOTIFICATION_KINDS = [
  'recipient_signed',
  'recipient_declined',
  'envelope_completed',
  'delivery_bounced',
  'expiring_soon',
  'expired',
  // FR-08-006, FR-08-045: integration problems for Owners and Admins.
  'webhook_disabled',
  'api_key_sender_inactive',
] as const;
export type InAppNotificationKind = (typeof IN_APP_NOTIFICATION_KINDS)[number];

/**
 * FR-07-050: a notification addressed to the envelope's sender also becomes a
 * bell item. Notices to signers and Copia recipients never do.
 */
export function inAppKindOf(
  kind: string,
  audience: string | null | undefined,
): InAppNotificationKind | null {
  if (kind === 'recipient_signed' || kind === 'delivery_bounced') return kind;
  if (audience !== 'sender') return null;
  return (IN_APP_NOTIFICATION_KINDS as readonly string[]).includes(kind)
    ? (kind as InAppNotificationKind)
    : null;
}

/**
 * FR-07-052: the preference that controls a member email, or null when it
 * cannot be turned off (bounces, declines, expiry, voids, account emails).
 */
export function preferenceFor(
  kind: string,
  audience: string | null | undefined,
): NotificationPreferenceKey | null {
  if (kind === 'recipient_signed') return 'recipientSigned';
  if (audience !== 'sender') return null;
  if (kind === 'envelope_completed') return 'envelopeCompleted';
  if (kind === 'expiring_soon') return 'expiringSoon';
  return null;
}

/** FR-07-052, FR-07-053: whether to email the member; the bell item is kept either way. */
export function wantsEmail(
  preferences: NotificationPreferences,
  kind: string,
  audience: string | null | undefined,
): boolean {
  const key = preferenceFor(kind, audience);
  return key === null || preferences[key];
}
