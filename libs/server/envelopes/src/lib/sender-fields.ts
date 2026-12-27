import { randomUUID } from 'node:crypto';
import { RuleViolation } from '@signatrak/server/core';
import type { PageSize } from '@signatrak/server/db';
import {
  isRoleKey,
  isSenderFieldType,
  isUuid,
  LIMITS,
  normalizeFieldStyle,
  normalizeSenderFieldConfig,
  SENDER_ONLY_FIELD_TYPES,
  senderFieldKeyFor,
  validateFieldPlacement,
  validateSenderValue,
  type FieldStyle,
  type FieldType,
  type NormalizedSenderFieldConfig,
  type SenderFieldType,
} from '@signatrak/shared/domain';

/* ───────────── Sender fields (FRD-05 amendment, FR-05-050..059) ───────────── */

/** One placement of a sender field, from the template or envelope editor. */
export interface SenderFieldInput {
  /** Present to update an existing sender field; absent to create one. */
  id?: string;
  documentId: string;
  /**
   * FR-05-052: an existing key places that value again; a new key starts a new
   * value. Absent: a new key from the label, or the field's own key on update.
   */
  key?: string | null;
  type: SenderFieldType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  required?: boolean;
  placeholder?: string | null;
  maxLength?: number | null;
  /** FRD-09 D6: this placement's own; null or absent is the default style. */
  style?: Partial<FieldStyle> | null;
  multiline?: boolean | null;
  minValue?: number | null;
  maxValue?: number | null;
  decimals?: number | null;
  options?: readonly string[] | null;
  defaultValue?: string | null;
}

/** The settings every placement of a key shares (BR-05-10). */
export interface SenderFieldSettings extends NormalizedSenderFieldConfig {
  placeholder: string | null;
}

export interface SenderFieldPlacement {
  /** The field's id; a new placement gets one here, so callers can return rows in request order. */
  id: string;
  /** False for a new placement. */
  existing: boolean;
  documentId: string;
  key: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  style: FieldStyle | null;
}

export interface SenderFieldPlan {
  placements: SenderFieldPlacement[];
  /** Per key in the request: the settings its placements take (the last input wins). */
  settings: Map<string, SenderFieldSettings>;
}

interface ExistingField {
  id: string;
  filledBy: 'signer' | 'sender';
  key: string | null;
}

const blankToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

/**
 * Checks a batch of sender field placements against the documents and the
 * fields already there, and assigns their keys (FR-05-051, FR-05-052, BR-05-10).
 */
export function planSenderFields(
  input: readonly SenderFieldInput[],
  docs: readonly { id: string; pages: PageSize[] | null }[],
  existing: readonly ExistingField[],
): SenderFieldPlan {
  if (input.length > LIMITS.maxFieldsPerRequest) {
    throw new RuleViolation('tooManyFieldsInRequest', { max: LIMITS.maxFieldsPerRequest });
  }
  const senderRows = new Map(
    existing.filter((f) => f.filledBy === 'sender').map((f) => [f.id, f.key as string]),
  );
  const newCount = input.filter((f) => !f.id).length;
  if (existing.length + newCount > LIMITS.maxFieldsPerEnvelope) {
    throw new RuleViolation('tooManyFields', { max: LIMITS.maxFieldsPerEnvelope });
  }

  const taken = new Set(senderRows.values());
  const placements: SenderFieldPlacement[] = [];
  const settings = new Map<string, SenderFieldSettings>();

  input.forEach((f, index) => {
    if (f.id !== undefined && !(isUuid(f.id) && senderRows.has(f.id))) {
      throw new RuleViolation('unknownField', { index });
    }
    if (!isSenderFieldType(f.type)) {
      throw new RuleViolation('invalidField', { index, issues: ['notASenderType'] });
    }
    const doc = docs.find((d) => d.id === f.documentId);
    if (!doc) throw new RuleViolation('unknownDocument', { index });
    if (!doc.pages) throw new RuleViolation('documentNotReady', { index });

    const normalized = normalizeSenderFieldConfig({
      type: f.type,
      label: f.label,
      required: f.required ?? true,
      maxLength: f.maxLength,
      multiline: f.multiline ?? false,
      minValue: f.minValue,
      maxValue: f.maxValue,
      decimals: f.decimals,
      options: f.options,
      defaultValue: f.defaultValue,
    });
    if (!normalized.ok)
      throw new RuleViolation('invalidSenderField', { index, issues: normalized.issues });
    const placeholder = f.type === 'text' ? blankToNull(f.placeholder) : null;
    if ((placeholder?.length ?? 0) > LIMITS.maxFieldLabelLength) {
      throw new RuleViolation('fieldLabelTooLong', { index, max: LIMITS.maxFieldLabelLength });
    }

    // FR-03-025: same geometry rules as any field; the label was checked above.
    const issues = validateFieldPlacement(
      { ...f, type: 'text', label: normalized.config.label, maxLength: null },
      doc.pages,
    ).filter((i) => i !== 'labelRequired');
    if (issues.length > 0) throw new RuleViolation('invalidField', { index, issues });

    let key: string;
    if (f.key != null && f.key !== '') {
      if (!isRoleKey(f.key)) throw new RuleViolation('invalidFieldKey', { index, key: f.key });
      key = f.key;
    } else if (f.id) {
      key = senderRows.get(f.id) as string;
    } else {
      key = senderFieldKeyFor(normalized.config.label, taken);
    }
    taken.add(key);

    placements.push({
      id: f.id ?? randomUUID(),
      existing: f.id !== undefined,
      documentId: f.documentId,
      key,
      page: f.page,
      x: f.x,
      y: f.y,
      width: f.width,
      height: f.height,
      style: checkedStyle(f.type, f.style, index),
    });
    settings.set(key, { ...normalized.config, placeholder });
  });

  // BR-05-10: count the keys that remain once this batch is saved.
  const moved = new Set(placements.flatMap((p) => (p.existing ? [p.id] : [])));
  const keys = new Set(placements.map((p) => p.key));
  for (const [id, key] of senderRows) if (!moved.has(id)) keys.add(key);
  if (keys.size > LIMITS.maxSenderFieldKeys) {
    throw new RuleViolation('tooManySenderFields', { max: LIMITS.maxSenderFieldKeys });
  }
  return { placements, settings };
}

/** The columns that store a key's settings, for an insert or an update. */
export function settingsColumns(s: SenderFieldSettings) {
  return {
    type: s.type as FieldType,
    label: s.label,
    required: s.required,
    placeholder: s.placeholder,
    maxLength: s.maxLength,
    multiline: s.multiline,
    minValue: s.minValue,
    maxValue: s.maxValue,
    decimals: s.decimals,
    options: s.options,
    defaultValue: s.defaultValue,
  };
}

/** Each placement with its key's settings, ready to insert. */
export function placementValues(plan: SenderFieldPlan) {
  return plan.placements.map(({ existing: _existing, ...p }) => {
    const settings = plan.settings.get(p.key);
    if (!settings) throw new Error(`No settings for sender field key ${p.key}`);
    return { ...p, ...settingsColumns(settings) };
  });
}

/** The saved rows of a plan's placements, in the order they were sent. */
export function inRequestOrder<R extends { id: string }>(
  plan: SenderFieldPlan,
  rows: readonly R[],
) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return plan.placements.flatMap((p) => byId.get(p.id) ?? []);
}

/** The value rules of a stored sender field row. */
export function rulesOf(row: {
  type: FieldType;
  maxLength: number | null;
  multiline: boolean;
  minValue: number | null;
  maxValue: number | null;
  decimals: number | null;
  options: string[] | null;
}) {
  return {
    type: row.type as SenderFieldType,
    maxLength: row.maxLength,
    multiline: row.multiline,
    minValue: row.minValue,
    maxValue: row.maxValue,
    decimals: row.decimals,
    options: row.options,
  };
}

export interface SenderValueInput {
  key: string;
  value: string | null;
}

/**
 * FR-05-059, BR-05-11: checks values sent by key against the fields they fill.
 * An unknown key or an invalid value refuses the whole request, naming the key.
 * Returns the canonical value for each key sent.
 */
export function readSenderValues<R extends Parameters<typeof rulesOf>[0] & { key: string | null }>(
  values: readonly SenderValueInput[],
  fieldRows: readonly R[],
): Map<string, string | null> {
  const byKey = new Map(fieldRows.flatMap((r) => (r.key ? [[r.key, r] as const] : [])));
  const out = new Map<string, string | null>();
  for (const { key, value } of values) {
    const row = byKey.get(key);
    if (!row) throw new RuleViolation('unknownFieldKey', { key });
    if (out.has(key)) throw new RuleViolation('duplicateFieldKey', { key });
    const checked = validateSenderValue(rulesOf(row), value);
    if (!checked.ok) throw new RuleViolation('invalidFieldValue', { key, issue: checked.issue });
    out.set(key, checked.value);
  }
  return out;
}

/** BR-09-07: the style to store, or a refusal the editor can show. */
export function checkedStyle(
  type: FieldType,
  style: Partial<FieldStyle> | null | undefined,
  index: number,
): FieldStyle | null {
  const checked = normalizeFieldStyle(type, style);
  if (!checked.ok) throw new RuleViolation('invalidFieldStyle', { index });
  return checked.style;
}

/** FR-05-050: a signer field may not take a type only sender fields have. */
export function assertSignerFieldType(type: FieldType, index: number): void {
  if (SENDER_ONLY_FIELD_TYPES.includes(type)) {
    throw new RuleViolation('invalidField', { index, issues: ['senderOnlyType'] });
  }
}
