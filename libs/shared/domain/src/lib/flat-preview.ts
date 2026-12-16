import type { FieldType } from './enums';
import { formatSenderValue } from './sender-fields';
import { formatSigningDate } from './signing';

/** A placed field as the PDF preview needs it (FR-03-028). */
export interface PreviewFieldInput {
  type: FieldType;
  filledBy: 'signer' | 'sender';
  label: string | null;
  key: string | null;
  options: readonly string[] | null;
  /** Envelope: the sender's value; template: null. */
  value: string | null;
  defaultValue: string | null;
  decimals: number | null;
  multiline: boolean;
  /** The signer (or template role) the field belongs to. */
  signerName: string | null;
}

export type PreviewSample =
  | { kind: 'image'; signature: 'signature' | 'initials' }
  | { kind: 'check' }
  | { kind: 'text'; text: string; multiline: boolean };

/** Número with no value: four digits, so the width of a typical amount shows. */
const SAMPLE_NUMBER = '1234';

/**
 * FR-03-028: the sample value a field prints with in the PDF preview, formatted
 * as sealing prints the real one (FR-05-057, BR-04-12). Every field gets one,
 * so every box can be checked.
 */
export function previewSample(field: PreviewFieldInput, today: Date): PreviewSample {
  const text = (t: string, multiline = false): PreviewSample => ({
    kind: 'text',
    text: t,
    multiline,
  });
  const name = field.label ?? field.key ?? '';

  if (field.filledBy === 'sender') {
    const config = { type: field.type, decimals: field.decimals } as Parameters<
      typeof formatSenderValue
    >[0];
    const value = field.value ?? field.defaultValue;
    if (value) return text(formatSenderValue(config, value), field.multiline);
    switch (field.type) {
      case 'date':
        return text(formatSigningDate(today));
      case 'number':
        return text(formatSenderValue(config, SAMPLE_NUMBER));
      case 'dropdown':
        return text(field.options?.[0] ?? name);
      default:
        return text(name, field.multiline);
    }
  }

  switch (field.type) {
    case 'signature':
    case 'initials':
      return { kind: 'image', signature: field.type };
    case 'checkbox':
      return { kind: 'check' };
    case 'name':
      return text(field.signerName ?? 'Nombre');
    case 'date_signed':
      return text(formatSigningDate(today));
    case 'dropdown':
      return text(field.options?.[0] ?? name);
    default:
      return text(name || 'Texto');
  }
}
