/**
 * Audit event types emitted by FRD-03, FRD-04 and FRD-06 ("Audit events and notifications").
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
  // FRD-06 sealing
  'envelope.sealed',
  'envelope.seal_failed',
  // FRD-02 hand-over (BR-02-06)
  'envelope.reassigned',
  // FRD-07 delivery
  'recipient.email_delivered',
  'recipient.email_bounced',
  'recipient.sms_sent',
] as const;
export type EnvelopeAuditEvent = (typeof ENVELOPE_AUDIT_EVENTS)[number];
