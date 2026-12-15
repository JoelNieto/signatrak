import type { FieldType } from './enums';

/** Minimum size in PDF points: signature and initials stay legible (FR-03-022). */
export const MIN_FIELD_SIZE: Record<FieldType, { width: number; height: number }> = {
  signature: { width: 90, height: 30 },
  initials: { width: 40, height: 24 },
  name: { width: 40, height: 12 },
  date_signed: { width: 40, height: 12 },
  text: { width: 24, height: 12 },
  checkbox: { width: 10, height: 10 },
  date: { width: 40, height: 12 },
  number: { width: 24, height: 12 },
  dropdown: { width: 24, height: 12 },
};

/** Default size when a field is dropped on a page, in PDF points (design system SignatureField at 72 dpi). */
export const DEFAULT_FIELD_SIZE: Record<FieldType, { width: number; height: number }> = {
  signature: { width: 165, height: 57 },
  initials: { width: 96, height: 48 },
  name: { width: 150, height: 20 },
  date_signed: { width: 110, height: 20 },
  text: { width: 150, height: 20 },
  checkbox: { width: 14, height: 14 },
  date: { width: 110, height: 20 },
  number: { width: 110, height: 20 },
  dropdown: { width: 150, height: 20 },
};

export const MAX_TEXT_FIELD_LENGTH = 500;

export interface FieldPlacement {
  type: FieldType;
  /** 1-based */
  page: number;
  /** PDF points from the page's top-left corner (FR-03-025). */
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string | null;
  maxLength?: number | null;
}

export type FieldIssue =
  'pageOutOfRange' | 'outsidePage' | 'tooSmall' | 'labelRequired' | 'invalidMaxLength';

/** Checks one field against its page (FR-03-022, FR-03-023, FR-03-025). Empty = valid. */
export function validateFieldPlacement(
  field: FieldPlacement,
  pages: readonly { width: number; height: number }[],
): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const page = pages[field.page - 1];
  if (!Number.isInteger(field.page) || !page) return ['pageOutOfRange'];

  const values = [field.x, field.y, field.width, field.height];
  if (
    values.some((v) => !Number.isFinite(v)) ||
    field.x < 0 ||
    field.y < 0 ||
    field.x + field.width > page.width + 0.01 ||
    field.y + field.height > page.height + 0.01
  ) {
    issues.push('outsidePage');
  }
  const min = MIN_FIELD_SIZE[field.type];
  if (field.width < min.width || field.height < min.height) issues.push('tooSmall');

  // FR-03-023: the signer reads the label of a Texto or a Lista to know what it asks.
  if ((field.type === 'text' || field.type === 'dropdown') && !field.label?.trim()) {
    issues.push('labelRequired');
  }
  if (field.type === 'text') {
    if (
      field.maxLength != null &&
      (!Number.isInteger(field.maxLength) ||
        field.maxLength < 1 ||
        field.maxLength > MAX_TEXT_FIELD_LENGTH)
    ) {
      issues.push('invalidMaxLength');
    }
  }
  return issues;
}
