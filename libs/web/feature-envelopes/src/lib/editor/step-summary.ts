import { translate, type MessageKey } from '@signatrak/shared/i18n';

type CountKey =
  | 'editor.summary.documents'
  | 'editor.summary.recipients'
  | 'editor.summary.roles'
  | 'editor.summary.fields';

/** "1 documento", "3 documentos": a step's summary in the editors' step menu. */
export function countLabel(n: number, key: CountKey): string {
  return n === 1 ? translate(`${key}One` as MessageKey) : translate(key, { n });
}
