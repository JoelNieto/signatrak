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
  minReminderIntervalDays: 1,
  maxReminderIntervalDays: 30,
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
  /*
   * Input-size guards, not in XR-12: they keep a single request or envelope
   * from growing without bound. Revisit if a pilot hits them.
   */
  maxTitleLength: 200,
  maxSubjectLength: 200,
  maxNameLength: 200,
  maxDocumentNameLength: 255,
  maxFieldLabelLength: 100,
  maxFieldsPerEnvelope: 2000,
  maxFieldsPerRequest: 500,
  /* FRD-04: signing ceremony */
  /** BR-04-01 */
  verificationCodeLength: 6,
  verificationCodeTtlMs: 10 * 60 * 1000,
  /** BR-04-02 */
  verificationCodeResendMs: 60 * 1000,
  verificationCodeSendsPerHour: 5,
  /** BR-04-03 */
  verificationMaxFailures: 5,
  verificationLockoutMs: 15 * 60 * 1000,
  /** FR-04-011 */
  signerSessionIdleMs: 30 * 60 * 1000,
  /** BR-04-08 */
  maxSignatureImageBytes: 2 * 1024 * 1024,
  /** BR-04-10 */
  declineReasonMinLength: 5,
  declineReasonMaxLength: 500,
  /* FRD-02: organizations */
  /** FR-02-001 */
  maxInvitesPerRequest: 20,
  invitationValidityDays: 7,
  /** BR-02-05 */
  invitationEmailsPerOrganizationPerDay: 50,
  maxInvitationResends: 3,
  /** FR-02-021: the organization default is narrower than what a sender may pick. */
  maxOrganizationReminderIntervalDays: 14,
  maxOrganizationNameLength: 120,
  maxMemberSearchLength: 100,
  /* FRD-05: templates */
  /** BR-05-07 */
  maxTemplatesPerOrganization: 500,
  /** FR-05-003 */
  maxTemplateNameLength: 120,
  maxTemplateDescriptionLength: 500,
  maxRoleNameLength: 60,
  /** FR-05-051 */
  maxSenderFieldLabelLength: 60,
  maxSenderTextLength: 1000,
  maxSenderNumberDecimals: 4,
  minDropdownOptions: 2,
  maxDropdownOptions: 20,
  maxDropdownOptionLength: 100,
  /** BR-05-10 */
  maxSenderFieldKeys: 100,
  /* FRD-07: notifications */
  /** FR-07-030: larger sealed PDFs go as a link instead of an attachment. */
  completedCopyAttachmentMaxBytes: 10 * 1024 * 1024,
  /** FR-07-031: the completed email's link opens the copy without a code for this long after sealing. */
  completedCopyLinkDays: 30,
  /** FR-07-003: retries after the first try, with backoff from 1 minute up to 2 hours. */
  notificationRetries: 6,
  notificationRetryDelaySeconds: 60,
  notificationRetryDelayMaxSeconds: 2 * 60 * 60,
  /** BR-07-05 */
  bounceSuppressionDays: 30,
  /** BR-07-07: SMS codes, on top of BR-04-02. */
  smsCodesPerRecipientPerHour: 3,
  smsCodesPerOrganizationPerDay: 50,
  /** FR-07-051 */
  inAppNotificationRetentionDays: 90,
  inAppNotificationListSize: 30,
} as const;

/** Display and business time zone (XR-02). Panama has no DST: always UTC-05:00. */
export const BUSINESS_TIME_ZONE = 'America/Panama';
export const BUSINESS_UTC_OFFSET_MINUTES = -5 * 60;

export const DEFAULT_PHONE_COUNTRY_CODE = '+507';
