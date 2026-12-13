/**
 * Audit event types emitted by FRD-03 and FRD-04 ("Audit events and notifications").
 */
export const ENVELOPE_AUDIT_EVENTS = [
  'envelope.created',
  'envelope.sent',
  'recipient.notified',
  'recipient.reminded',
  'recipient.corrected',
  'envelope.expiry_extended',
  'envelope.expiring_soon',
  'envelope.expired',
  'envelope.voided',
  'document.downloaded',
  // FRD-04 signing ceremony
  'recipient.code_sent',
  'recipient.code_failed',
  'recipient.verification_locked',
  'recipient.viewed',
  'recipient.consented',
  'field.signed',
  'recipient.signed',
  'recipient.declined',
  'envelope.completed',
] as const;
export type EnvelopeAuditEvent = (typeof ENVELOPE_AUDIT_EVENTS)[number];
