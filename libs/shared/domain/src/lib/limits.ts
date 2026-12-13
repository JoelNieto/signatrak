/** Numeric limits and defaults from XR-12 (FRD-00) and FRD-03. */
export const LIMITS = {
  /** XR-12 / BR-03-01 */
  maxPdfBytes: 25 * 1024 * 1024,
  maxPdfPages: 200,
  maxDocumentsPerEnvelope: 10,
  maxRecipientsPerEnvelope: 20,
  /** FR-03-030 */
  maxMessageLength: 1000,
  /** FR-03-031 */
  defaultExpiryDays: 30,
  minExpiryDays: 1,
  maxExpiryDays: 120,
  /** FR-03-032 */
  defaultReminderIntervalDays: 3,
  /** FR-03-052 */
  manualReminderCooldownMs: 60 * 60 * 1000,
  /** BR-03-11 */
  voidReasonMinLength: 5,
  voidReasonMaxLength: 500,
  /** BR-03-12 */
  draftRetentionDays: 90,
  draftDeletionWarningDays: 7,
  /** FR-03-022 */
  editorUndoDepth: 20,
} as const;

/** Display and business time zone (XR-02). Panama has no DST: always UTC-05:00. */
export const BUSINESS_TIME_ZONE = 'America/Panama';
export const BUSINESS_UTC_OFFSET_MINUTES = -5 * 60;

export const DEFAULT_PHONE_COUNTRY_CODE = '+507';
