import type { FieldType, RecipientType } from './enums';
import { LIMITS } from './limits';
import { normalizeEmail } from './contact';

export interface DraftForSend {
  documents: readonly { id: string }[];
  recipients: readonly {
    id: string;
    name: string;
    email: string;
    type: RecipientType;
  }[];
  fields: readonly { recipientId: string; type: FieldType }[];
  expiryDays: number;
  message?: string | null;
  /** FR-05-054: one entry per sender field placement; placements of a key share the value. */
  senderFields?: readonly {
    key: string;
    label: string | null;
    required: boolean;
    value: string | null;
    /** BR-09-10: false when the value is too long for this placement's box. */
    fits?: boolean;
    /** BR-09-11: characters of the value that cannot print. */
    unprintable?: readonly string[];
  }[];
  /** BR-09-11: names in a Nombre field, and Lista options, with characters that cannot print. */
  unprintable?: readonly (
    | { what: 'name'; recipientId: string; nombre: string; characters: readonly string[] }
    | { what: 'option'; recipientId: string; campo: string; characters: readonly string[] }
  )[];
}

/** Issue codes map to i18n keys under `send.*`. */
export type SendIssue =
  | { code: 'noDocuments' }
  | { code: 'tooManyDocuments'; max: number }
  | { code: 'noSigners' }
  | { code: 'tooManyRecipients'; max: number }
  | { code: 'invalidEmail'; recipientId: string; nombre: string }
  | { code: 'duplicateSigner'; recipientId: string; email: string }
  | { code: 'missingSignature'; recipientId: string; nombre: string }
  | { code: 'invalidExpiry'; min: number; max: number }
  | { code: 'messageTooLong'; max: number }
  /** FR-05-054: a required sender value is still empty. */
  | { code: 'senderFieldMissing'; key: string; campo: string }
  /** BR-09-10: a sender value does not fit one of its boxes at a readable size. */
  | { code: 'senderValueDoesNotFit'; key: string; campo: string }
  /** BR-09-11: characters that cannot print, listed in `caracteres`. */
  | { code: 'senderValueUnprintable'; key: string; campo: string; caracteres: string }
  | { code: 'nameUnprintable'; recipientId: string; nombre: string; caracteres: string }
  | { code: 'optionUnprintable'; recipientId: string; campo: string; caracteres: string }
  /** A document is still being processed (FR-03-003); added by the server. */
  | { code: 'documentsProcessing' };

/**
 * Lists everything that blocks sending a draft (FR-03-040, BR-03-01/03/04/05).
 * An empty list means the envelope can be sent.
 */
export function validateForSend(draft: DraftForSend): SendIssue[] {
  const issues: SendIssue[] = [];

  if (draft.documents.length === 0) issues.push({ code: 'noDocuments' });
  if (draft.documents.length > LIMITS.maxDocumentsPerEnvelope) {
    issues.push({ code: 'tooManyDocuments', max: LIMITS.maxDocumentsPerEnvelope });
  }
  if (draft.recipients.length > LIMITS.maxRecipientsPerEnvelope) {
    issues.push({ code: 'tooManyRecipients', max: LIMITS.maxRecipientsPerEnvelope });
  }

  const signers = draft.recipients.filter((r) => r.type === 'signer');
  if (signers.length === 0) issues.push({ code: 'noSigners' });

  const seen = new Set<string>();
  for (const r of draft.recipients) {
    const email = normalizeEmail(r.email);
    if (!email) {
      issues.push({ code: 'invalidEmail', recipientId: r.id, nombre: r.name });
      continue;
    }
    if (r.type !== 'signer') continue;
    if (seen.has(email)) {
      issues.push({ code: 'duplicateSigner', recipientId: r.id, email });
    }
    seen.add(email);
  }

  for (const s of signers) {
    const hasSignature = draft.fields.some((f) => f.recipientId === s.id && f.type === 'signature');
    if (!hasSignature) {
      issues.push({ code: 'missingSignature', recipientId: s.id, nombre: s.name });
    }
  }

  if (
    !Number.isInteger(draft.expiryDays) ||
    draft.expiryDays < LIMITS.minExpiryDays ||
    draft.expiryDays > LIMITS.maxExpiryDays
  ) {
    issues.push({
      code: 'invalidExpiry',
      min: LIMITS.minExpiryDays,
      max: LIMITS.maxExpiryDays,
    });
  }
  if ((draft.message?.length ?? 0) > LIMITS.maxMessageLength) {
    issues.push({ code: 'messageTooLong', max: LIMITS.maxMessageLength });
  }

  const reported = new Set<string>();
  for (const f of draft.senderFields ?? []) {
    if (!f.required || (f.value ?? '').trim() !== '' || reported.has(f.key)) continue;
    reported.add(f.key);
    issues.push({ code: 'senderFieldMissing', key: f.key, campo: f.label ?? f.key });
  }
  for (const f of draft.senderFields ?? []) {
    if (!f.unprintable?.length || reported.has(f.key)) continue;
    reported.add(f.key);
    issues.push({
      code: 'senderValueUnprintable',
      key: f.key,
      campo: f.label ?? f.key,
      caracteres: listCharacters(f.unprintable),
    });
  }
  for (const f of draft.senderFields ?? []) {
    if (f.fits !== false || reported.has(f.key)) continue;
    reported.add(f.key);
    issues.push({ code: 'senderValueDoesNotFit', key: f.key, campo: f.label ?? f.key });
  }

  const seenTexts = new Set<string>();
  for (const { characters, ...u } of draft.unprintable ?? []) {
    const id = u.what === 'name' ? u.recipientId : `${u.recipientId}:${u.campo}`;
    if (characters.length === 0 || seenTexts.has(id)) continue;
    seenTexts.add(id);
    const caracteres = listCharacters(characters);
    if (u.what === 'name') {
      const { recipientId, nombre } = u;
      issues.push({ code: 'nameUnprintable', recipientId, nombre, caracteres });
    } else {
      const { recipientId, campo } = u;
      issues.push({ code: 'optionUnprintable', recipientId, campo, caracteres });
    }
  }

  return issues;
}

/** BR-09-11: "😀 李", up to five, for the message. */
export function listCharacters(characters: readonly string[]): string {
  return characters.slice(0, 5).join(' ');
}
