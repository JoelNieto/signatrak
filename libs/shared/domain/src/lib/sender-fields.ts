import type { FieldType } from './enums';
import { LIMITS } from './limits';
import { keyFor } from './templates';

/* ───────────── Sender fields (FRD-05 amendment, FR-05-050..059) ───────────── */

/** FR-05-050: Texto, Fecha, Número and Lista; signature-type fields stay with signers. */
export const SENDER_FIELD_TYPES = [
  'text',
  'date',
  'number',
  'dropdown',
] as const satisfies readonly FieldType[];
export type SenderFieldType = (typeof SENDER_FIELD_TYPES)[number];

/** Field types only a sender field can have: a signer never gets Fecha or Número (Lista is for both, FR-03-020). */
export const SENDER_ONLY_FIELD_TYPES: readonly FieldType[] = ['date', 'number'];

/**
 * FR-05-051, FR-03-023: a Lista's options, trimmed: 2 to 20, none blank or too
 * long, all different. Null when they break a rule.
 */
export function normalizeDropdownOptions(
  options: readonly string[] | null | undefined,
): string[] | null {
  const out = (options ?? []).map((o) => o.trim());
  return out.length < LIMITS.minDropdownOptions ||
    out.length > LIMITS.maxDropdownOptions ||
    out.some((o) => !o || o.length > LIMITS.maxDropdownOptionLength) ||
    new Set(out).size !== out.length
    ? null
    : out;
}

export function isSenderFieldType(type: FieldType): type is SenderFieldType {
  return (SENDER_FIELD_TYPES as readonly FieldType[]).includes(type);
}

/** FR-05-051: what a sender field asks for; the same for every placement of a key. */
export interface SenderFieldConfig {
  type: SenderFieldType;
  label: string;
  required: boolean;
  /** Texto: up to 1,000 characters; empty means the maximum. */
  maxLength?: number | null;
  /** Texto: may hold line breaks. */
  multiline?: boolean;
  /** Número */
  minValue?: number | null;
  maxValue?: number | null;
  decimals?: number | null;
  /** Lista: 2 to 20 options. */
  options?: readonly string[] | null;
  /** Stored in the same canonical form as a value (`validateSenderValue`). */
  defaultValue?: string | null;
}

export type SenderFieldConfigIssue =
  | 'labelRequired'
  | 'labelTooLong'
  | 'invalidMaxLength'
  | 'invalidDecimals'
  | 'invalidRange'
  | 'invalidOptions'
  | 'invalidDefault';

export interface NormalizedSenderFieldConfig {
  type: SenderFieldType;
  label: string;
  required: boolean;
  maxLength: number | null;
  multiline: boolean;
  minValue: number | null;
  maxValue: number | null;
  decimals: number | null;
  options: string[] | null;
  defaultValue: string | null;
}

/**
 * FR-05-051: checks a sender field's settings and drops those that don't apply
 * to its type. Returns the issues, or the settings as they should be stored.
 */
export function normalizeSenderFieldConfig(
  config: SenderFieldConfig,
):
  | { ok: true; config: NormalizedSenderFieldConfig }
  | { ok: false; issues: SenderFieldConfigIssue[] } {
  const issues: SenderFieldConfigIssue[] = [];
  const label = config.label.trim();
  if (!label) issues.push('labelRequired');
  if (label.length > LIMITS.maxSenderFieldLabelLength) issues.push('labelTooLong');

  const out: NormalizedSenderFieldConfig = {
    type: config.type,
    label,
    required: config.required,
    maxLength: null,
    multiline: false,
    minValue: null,
    maxValue: null,
    decimals: null,
    options: null,
    defaultValue: null,
  };

  if (config.type === 'text') {
    const max = config.maxLength ?? null;
    if (max != null && (!Number.isInteger(max) || max < 1 || max > LIMITS.maxSenderTextLength)) {
      issues.push('invalidMaxLength');
    }
    out.maxLength = max;
    out.multiline = config.multiline === true;
  }

  if (config.type === 'number') {
    const decimals = config.decimals ?? 0;
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > LIMITS.maxSenderNumberDecimals) {
      issues.push('invalidDecimals');
    }
    const min = config.minValue ?? null;
    const max = config.maxValue ?? null;
    if (
      (min != null && !Number.isFinite(min)) ||
      (max != null && !Number.isFinite(max)) ||
      (min != null && max != null && min > max)
    ) {
      issues.push('invalidRange');
    }
    out.decimals = decimals;
    out.minValue = min;
    out.maxValue = max;
  }

  if (config.type === 'dropdown') {
    const options = normalizeDropdownOptions(config.options);
    if (!options) issues.push('invalidOptions');
    out.options = options ?? [];
  }

  if (issues.length > 0) return { ok: false, issues };

  if (config.defaultValue != null && config.defaultValue.trim() !== '') {
    const checked = validateSenderValue(out, config.defaultValue);
    if (!checked.ok) return { ok: false, issues: ['invalidDefault'] };
    out.defaultValue = checked.value;
  }
  return { ok: true, config: out };
}

export type SenderValueIssue =
  | 'tooLong'
  | 'lineBreak'
  | 'notANumber'
  | 'tooManyDecimals'
  | 'belowMinimum'
  | 'aboveMaximum'
  | 'notADate'
  | 'notAnOption';

type ValueRules = Pick<
  NormalizedSenderFieldConfig,
  'type' | 'maxLength' | 'multiline' | 'minValue' | 'maxValue' | 'decimals' | 'options'
>;

const NUMBER = /^-?\d{1,15}(?:\.(\d+))?$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * BR-05-11: checks a value against its field, whatever its source (editor,
 * dialog or API), and returns it in canonical form: Número with "." and the
 * field's decimals ("1200.00"), Fecha as YYYY-MM-DD. Blank means no value (null).
 */
export function validateSenderValue(
  field: ValueRules,
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; issue: SenderValueIssue } {
  const value = raw?.trim() ?? '';
  if (value === '') return { ok: true, value: null };

  switch (field.type) {
    case 'text': {
      const max = field.maxLength ?? LIMITS.maxSenderTextLength;
      if (value.length > max) return { ok: false, issue: 'tooLong' };
      if (!field.multiline && /[\r\n]/.test(value)) return { ok: false, issue: 'lineBreak' };
      return { ok: true, value };
    }
    case 'number': {
      const match = NUMBER.exec(value);
      if (!match) return { ok: false, issue: 'notANumber' };
      const decimals = field.decimals ?? 0;
      if ((match[1]?.length ?? 0) > decimals) return { ok: false, issue: 'tooManyDecimals' };
      const n = Number(value);
      if (field.minValue != null && n < field.minValue) return { ok: false, issue: 'belowMinimum' };
      if (field.maxValue != null && n > field.maxValue) return { ok: false, issue: 'aboveMaximum' };
      return { ok: true, value: n.toFixed(decimals) };
    }
    case 'date': {
      const match = ISO_DATE.exec(value);
      if (!match) return { ok: false, issue: 'notADate' };
      const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
      const date = new Date(Date.UTC(y, m - 1, d));
      if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
        return { ok: false, issue: 'notADate' };
      }
      return { ok: true, value };
    }
    case 'dropdown':
      return field.options?.includes(value)
        ? { ok: true, value }
        : { ok: false, issue: 'notAnOption' };
  }
}

const NUMBER_FORMATS = new Map<number, Intl.NumberFormat>();

/**
 * FR-05-057: a stored value as it is printed on the page and in the sealed PDF:
 * Fecha as dd/mm/aaaa, Número with es-PA separators ("1,200.00").
 */
export function formatSenderValue(
  field: Pick<NormalizedSenderFieldConfig, 'type' | 'decimals'>,
  value: string,
): string {
  if (field.type === 'date') {
    const match = ISO_DATE.exec(value);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
  }
  if (field.type === 'number') {
    const decimals = field.decimals ?? 0;
    let format = NUMBER_FORMATS.get(decimals);
    if (!format) {
      format = new Intl.NumberFormat('es-PA', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      NUMBER_FORMATS.set(decimals, format);
    }
    const n = Number(value);
    return Number.isFinite(n) ? format.format(n) : value;
  }
  return value;
}

/**
 * FR-05-052, BR-05-10: a new sender field's key, from its first label. Keys
 * follow the role key format in their own namespace; a taken key gets "-2".
 */
export function senderFieldKeyFor(label: string, taken: Iterable<string> = []): string {
  return keyFor(label, taken, 'dato');
}
