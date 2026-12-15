/**
 * Core enumerations shared by the API and the web app.
 * Code uses English values; users see the Spanish labels from @signatrak/shared/i18n.
 * See FRD-00 (domain model) and FRD-03 (data touched).
 */

export const ENVELOPE_STATUSES = [
  'draft', // Borrador
  'sent', // Enviado
  'viewed', // Visto
  'completed', // Firmado
  'declined', // Rechazado
  'expired', // Vencido
  'voided', // Anulado
] as const;
export type EnvelopeStatus = (typeof ENVELOPE_STATUSES)[number];

/** States in which an envelope can no longer change. */
export const TERMINAL_ENVELOPE_STATUSES: readonly EnvelopeStatus[] = [
  'completed',
  'declined',
  'expired',
  'voided',
];

export const RECIPIENT_TYPES = ['signer', 'cc'] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];

export const RECIPIENT_STATUSES = [
  'pending', // Pendiente: routing turn not started yet
  'sent', // Enviado
  'viewed', // Visto
  'signed', // Firmado
  'declined', // Rechazado
] as const;
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];

export const VERIFICATION_METHODS = ['email', 'sms'] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

export const FIELD_TYPES = [
  'signature', // Firma
  'initials', // Iniciales
  'name', // Nombre
  'date_signed', // Fecha de firma
  'text', // Texto
  'checkbox', // Casilla
  // Sender fields only (FR-05-050); 'text' serves both.
  'date', // Fecha
  'number', // Número
  'dropdown', // Lista
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Who fills a field: a signer while signing, or the sender before sending (FR-05-050). */
export const FIELD_FILLERS = ['signer', 'sender'] as const;
export type FieldFiller = (typeof FIELD_FILLERS)[number];

/** Field types filled by the system when the signer signs (FR-03-024). */
export const AUTO_FILLED_FIELD_TYPES: readonly FieldType[] = ['name', 'date_signed'];

export const MEMBER_ROLES = ['owner', 'admin', 'member'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** What a signer adopts once and reuses (FR-04-030, FR-04-031). */
export const SIGNATURE_KINDS = ['signature', 'initials'] as const;
export type SignatureKind = (typeof SIGNATURE_KINDS)[number];

/** How an adopted signature was made (FR-04-030). */
export const SIGNATURE_METHODS = ['draw', 'type', 'upload'] as const;
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number];

/** The three handwriting fonts for a typed signature (FR-04-030). */
export const SIGNATURE_FONTS = ['dancing-script', 'caveat', 'great-vibes'] as const;
export type SignatureFont = (typeof SIGNATURE_FONTS)[number];

/** How a signer session was started: a one-time code, or a logged-in member (FR-04-004). */
export const SIGNER_SESSION_METHODS = ['code', 'member'] as const;
export type SignerSessionMethod = (typeof SIGNER_SESSION_METHODS)[number];

/** FRD-06 sealing job lifecycle (FR-06-040, FR-06-041). */
export const SEALING_JOB_STATUSES = ['pending', 'running', 'done', 'failed'] as const;
export type SealingJobStatus = (typeof SEALING_JOB_STATUSES)[number];

/** FRD-07: where a notification is in its delivery (FR-07-001, FR-07-020). */
export const NOTIFICATION_STATUSES = [
  'queued',
  'sent',
  'delivered',
  'delayed',
  'bounced',
  'complained',
  'failed',
  'dropped',
] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/** FRD-07: how a notification travels (FR-07-040). */
export const NOTIFICATION_CHANNELS = ['email', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
