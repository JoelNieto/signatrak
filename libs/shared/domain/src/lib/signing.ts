import type {
  EnvelopeStatus,
  FieldType,
  RecipientStatus,
  RecipientType,
  SignatureFont,
  SignatureMethod,
} from './enums';
import { AUTO_FILLED_FIELD_TYPES, SIGNATURE_FONTS } from './enums';
import { MAX_TEXT_FIELD_LENGTH } from './fields';
import { BUSINESS_UTC_OFFSET_MINUTES, LIMITS } from './limits';

/*
 * FRD-04 signing ceremony: pure rules shared by the signing service and the
 * signer page. Nothing here touches I/O.
 */

/* ───────────── Link validity (FR-04-001, FR-04-003, BR-04-05, BR-04-13) ───────────── */

/**
 * Why a signing link no longer works. Each maps to a `sign.link.*` message.
 * `invalid` is used for unknown tokens and anything that must not reveal more.
 */
export const SIGNING_LINK_PROBLEMS = [
  'invalid',
  'replaced',
  'voided',
  'expired',
  'declined',
  'signed',
] as const;
export type SigningLinkProblem = (typeof SIGNING_LINK_PROBLEMS)[number];

export interface SigningLinkInput {
  envelopeStatus: EnvelopeStatus;
  expiresAt: Date | null;
  recipientType: RecipientType;
  recipientStatus: RecipientStatus;
  /** The version in the link equals the recipient's current token version. */
  currentVersion: boolean;
}

/**
 * FR-04-001: a link works while the signer's turn has started, they have not
 * finished, and the envelope is Enviado or Visto. Otherwise FR-04-003 says why.
 * An envelope past its expiry date counts as expired even before the expiry job runs.
 */
export function signingLinkProblem(
  input: SigningLinkInput,
  now: Date = new Date(),
): SigningLinkProblem | null {
  if (input.recipientType !== 'signer') return 'invalid';
  if (input.envelopeStatus === 'voided') return 'voided';
  if (!input.currentVersion) return 'replaced';
  // Their own signature first: "Usted ya firmó" also once the envelope is complete.
  if (input.recipientStatus === 'signed') return 'signed';
  if (input.envelopeStatus === 'declined' || input.recipientStatus === 'declined')
    return 'declined';
  if (
    input.envelopeStatus === 'expired' ||
    (input.expiresAt !== null && now.getTime() > input.expiresAt.getTime())
  ) {
    return 'expired';
  }
  if (input.envelopeStatus !== 'sent' && input.envelopeStatus !== 'viewed') return 'invalid';
  // Turn not started yet (FR-03-013): the signer has no link to use.
  if (input.recipientStatus === 'pending') return 'invalid';
  return null;
}

/* ───────────── One-time codes (BR-04-01..03) ───────────── */

export type CodeRequestBlock =
  | { reason: 'codeTooSoon'; retryAfterMs: number }
  | { reason: 'codeHourlyLimit'; retryAfterMs: number }
  | { reason: 'locked'; retryAfterMs: number };

/**
 * BR-04-02: a new code after 60 s, at most 5 per hour per recipient. BR-04-03:
 * none while locked out. `sentAt` holds the times earlier codes were sent.
 */
export function codeRequestBlock(
  sentAt: readonly Date[],
  lockedUntil: Date | null,
  now: Date = new Date(),
): CodeRequestBlock | null {
  const t = now.getTime();
  if (lockedUntil && lockedUntil.getTime() > t) {
    return { reason: 'locked', retryAfterMs: lockedUntil.getTime() - t };
  }
  const hour = 60 * 60 * 1000;
  const recent = sentAt
    .map((d) => d.getTime())
    .filter((s) => t - s < hour)
    .sort((a, b) => a - b);
  const last = recent.at(-1);
  if (last !== undefined && t - last < LIMITS.verificationCodeResendMs) {
    return { reason: 'codeTooSoon', retryAfterMs: LIMITS.verificationCodeResendMs - (t - last) };
  }
  if (recent.length >= LIMITS.verificationCodeSendsPerHour) {
    const oldest = recent[recent.length - LIMITS.verificationCodeSendsPerHour];
    return { reason: 'codeHourlyLimit', retryAfterMs: oldest + hour - t };
  }
  return null;
}

export function isLockedOut(lockedUntil: Date | null, now: Date = new Date()): boolean {
  return lockedUntil !== null && lockedUntil.getTime() > now.getTime();
}

export interface WrongCodeOutcome {
  failures: number;
  /** Tries left before the lockout; 0 when this failure locked the recipient. */
  remaining: number;
  lockedUntil: Date | null;
}

/**
 * BR-04-03: counts a wrong code. The 5th consecutive failure locks verification
 * for 15 minutes and resets the count, so the next round starts fresh.
 */
export function afterWrongCode(failuresSoFar: number, now: Date = new Date()): WrongCodeOutcome {
  const failures = failuresSoFar + 1;
  if (failures >= LIMITS.verificationMaxFailures) {
    return {
      failures: 0,
      remaining: 0,
      lockedUntil: new Date(now.getTime() + LIMITS.verificationLockoutMs),
    };
  }
  return { failures, remaining: LIMITS.verificationMaxFailures - failures, lockedUntil: null };
}

/** BR-04-01: the code is 6 digits. Accepts pasted codes with spaces or dashes (FR-04-013). */
export function normalizeVerificationCode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, '');
  return new RegExp(`^\\d{${LIMITS.verificationCodeLength}}$`).test(digits) ? digits : null;
}

/* ───────────── Sessions (FR-04-011) ───────────── */

export function isSignerSessionActive(
  session: { lastActivityAt: Date; endedAt: Date | null },
  now: Date = new Date(),
): boolean {
  return (
    session.endedAt === null &&
    now.getTime() - session.lastActivityAt.getTime() < LIMITS.signerSessionIdleMs
  );
}

/* ───────────── Pre-verification summary (FR-04-002) ───────────── */

/** "jo•••@ejemplo.com": enough to recognise the address, not to learn it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  const local = email.slice(0, at);
  const shown = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${shown}•••${email.slice(at)}`;
}

/** "+507 ••••-1234": the country code and the last four digits. */
export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  const last = digits.slice(-4);
  const country = e164.startsWith('+507') ? '+507 ' : e164.startsWith('+') ? '+' : '';
  return `${country}••••-${last}`;
}

/* ───────────── Adopted signature (FR-04-031, BR-04-08) ───────────── */

/** FR-04-031: typed initials default to the first letter of each word of the name, at most 3. */
export function defaultInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => w.charAt(0).toLocaleUpperCase('es-PA'))
    .join('');
}

export type SignatureImageType = 'png' | 'jpeg';

/** BR-04-08: PNG or JPG by content (magic bytes), not by name. */
export function detectSignatureImageType(bytes: Uint8Array): SignatureImageType | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  return null;
}

export type SignatureImageIssue = 'signatureEmpty' | 'signatureTooLarge' | 'signatureInvalidType';

/** BR-04-08: at most 2 MB, PNG or JPG. */
export function validateSignatureImage(bytes: Uint8Array): SignatureImageIssue | null {
  if (bytes.length === 0) return 'signatureEmpty';
  if (bytes.length > LIMITS.maxSignatureImageBytes) return 'signatureTooLarge';
  if (!detectSignatureImageType(bytes)) return 'signatureInvalidType';
  return null;
}

/** FR-04-030: the longest text a typed signature takes. */
export const MAX_TYPED_SIGNATURE_LENGTH = 100;

export interface SignatureInput {
  method: SignatureMethod;
  /** The PNG or JPG as drawn, typed (rendered by the page) or uploaded. */
  image: Uint8Array;
  font?: string | null;
  typedText?: string | null;
}

export type SignatureInputIssue =
  SignatureImageIssue | 'invalidSignatureFont' | 'invalidTypedSignature';

export type SignatureInputCheck =
  | { issue: SignatureInputIssue; params: Record<string, number> }
  | { issue: null; font: SignatureFont | null; typedText: string | null };

/**
 * FR-04-030, FR-04-031, BR-04-08: the same check for a signature adopted in the
 * ceremony and one saved in the profile (FR-01-051). Font and text are kept
 * only for typed signatures.
 */
export function checkSignatureInput(input: SignatureInput): SignatureInputCheck {
  const issue = validateSignatureImage(input.image);
  if (issue) return { issue, params: { maxBytes: LIMITS.maxSignatureImageBytes } };
  if (input.method !== 'type') return { issue: null, font: null, typedText: null };
  const font = SIGNATURE_FONTS.find((f) => f === input.font);
  if (!font) return { issue: 'invalidSignatureFont', params: {} };
  const typedText = input.typedText?.trim() ?? '';
  if (!typedText || typedText.length > MAX_TYPED_SIGNATURE_LENGTH) {
    return { issue: 'invalidTypedSignature', params: { max: MAX_TYPED_SIGNATURE_LENGTH } };
  }
  return { issue: null, font, typedText };
}

/* ───────────── Fields (FR-04-023, FR-04-034, BR-04-09) ───────────── */

export interface SignerField {
  id: string;
  type: FieldType;
  required: boolean;
  /** Document order within the envelope, then position. */
  documentOrder: number;
  page: number;
  x: number;
  y: number;
  maxLength?: number | null;
  value: string | null;
  filledAt: Date | null;
}

/** Fields the signer completes themselves; Nombre and Fecha de firma are filled at finish (FR-04-034). */
export function isSignerFillable(type: FieldType): boolean {
  return !AUTO_FILLED_FIELD_TYPES.includes(type);
}

/**
 * Whether a field counts as complete. A Casilla counts only when ticked
 * (BR-04-09); Firma and Iniciales once signed; Texto when not blank; Lista once chosen.
 */
export function isFieldComplete(field: Pick<SignerField, 'type' | 'value' | 'filledAt'>): boolean {
  switch (field.type) {
    case 'checkbox':
      return field.value === 'true';
    case 'signature':
    case 'initials':
      return field.filledAt !== null;
    case 'text':
      return !!field.value?.trim();
    case 'dropdown':
      return !!field.value;
    default:
      return true;
  }
}

/** Reading order on the page: document, page, top to bottom, left to right. */
function byPosition(a: SignerField, b: SignerField): number {
  return (
    a.documentOrder - b.documentOrder ||
    a.page - b.page ||
    Math.round(a.y) - Math.round(b.y) ||
    a.x - b.x ||
    a.id.localeCompare(b.id)
  );
}

export interface SignerProgress {
  /** Fillable fields in guide order: required first, then optional (FR-04-023). */
  order: string[];
  total: number;
  completed: number;
  /** The next field still to complete, or null when all are. */
  next: string | null;
  /** Every required field is complete, so "Finalizar firma" is available (FR-04-040). */
  canFinish: boolean;
}

/**
 * FR-04-023: progress ("Campo 3 de 8") and the field "Siguiente" scrolls to:
 * required fields first, each group in reading order.
 */
export function signerProgress(fields: readonly SignerField[]): SignerProgress {
  const fillable = fields.filter((f) => isSignerFillable(f.type));
  const ordered = [
    ...fillable.filter((f) => f.required).sort(byPosition),
    ...fillable.filter((f) => !f.required).sort(byPosition),
  ];
  const next = ordered.find((f) => !isFieldComplete(f)) ?? null;
  return {
    order: ordered.map((f) => f.id),
    total: ordered.length,
    completed: ordered.filter(isFieldComplete).length,
    next: next?.id ?? null,
    canFinish: ordered.filter((f) => f.required).every(isFieldComplete),
  };
}

export type FieldValueIssue =
  'fieldNotFillable' | 'textTooLong' | 'invalidCheckboxValue' | 'notAnOption';

/**
 * FR-04-034, BR-04-09: what a signer may write into a Texto, Casilla or Lista field.
 * Firma and Iniciales are signed with an adopted signature, not a value.
 */
export function validateFieldValue(
  field: { type: FieldType; maxLength?: number | null; options?: readonly string[] | null },
  value: string,
): FieldValueIssue | null {
  switch (field.type) {
    case 'text':
      return value.length > (field.maxLength ?? MAX_TEXT_FIELD_LENGTH) ? 'textTooLong' : null;
    case 'checkbox':
      return value === 'true' || value === 'false' ? null : 'invalidCheckboxValue';
    case 'dropdown':
      return field.options?.includes(value) ? null : 'notAnOption';
    default:
      return 'fieldNotFillable';
  }
}

/* ───────────── Finish and decline (BR-04-10, BR-04-12) ───────────── */

/** BR-04-10: 5 to 500 characters after trimming. */
export function isValidDeclineReason(reason: string): boolean {
  const n = reason.trim().length;
  return n >= LIMITS.declineReasonMinLength && n <= LIMITS.declineReasonMaxLength;
}

/** BR-04-12: Fecha de firma is the finish date in America/Panama, dd/mm/aaaa (XR-02). */
export function formatSigningDate(instant: Date): string {
  const local = new Date(instant.getTime() + BUSINESS_UTC_OFFSET_MINUTES * 60_000);
  const dd = String(local.getUTCDate()).padStart(2, '0');
  const mm = String(local.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${local.getUTCFullYear()}`;
}

/** Version of the consent text recorded with each Consent (FR-04-020). Bump when `sign.consent` changes. */
export const CONSENT_TEXT_VERSION = '2026-12-13';
