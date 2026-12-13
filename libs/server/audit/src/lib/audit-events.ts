/**
 * Audit event types emitted by FRD-03 ("Audit events and notifications").
 * Recipient-driven events (viewed, signed, declined, completed) come from FRD-04/06.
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
] as const;
export type EnvelopeAuditEvent = (typeof ENVELOPE_AUDIT_EVENTS)[number];
