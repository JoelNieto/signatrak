import type {
  FieldRow,
  SenderFieldRow,
  SignerFieldRow,
  TemplateFieldRow,
  TemplateSenderFieldRow,
  TemplateSignerFieldRow,
} from './types';

/*
 * Who fills a field (FR-05-050). The check constraints on `fields` and
 * `template_fields` guarantee these shapes, so filtering on `filledBy` narrows.
 */

export function signerFieldsOf(rows: readonly FieldRow[]): SignerFieldRow[] {
  return rows.filter((r): r is SignerFieldRow => r.filledBy === 'signer');
}

export function senderFieldsOf(rows: readonly FieldRow[]): SenderFieldRow[] {
  return rows.filter((r): r is SenderFieldRow => r.filledBy === 'sender');
}

export function templateSignerFieldsOf(
  rows: readonly TemplateFieldRow[],
): TemplateSignerFieldRow[] {
  return rows.filter((r): r is TemplateSignerFieldRow => r.filledBy === 'signer');
}

export function templateSenderFieldsOf(
  rows: readonly TemplateFieldRow[],
): TemplateSenderFieldRow[] {
  return rows.filter((r): r is TemplateSenderFieldRow => r.filledBy === 'sender');
}
