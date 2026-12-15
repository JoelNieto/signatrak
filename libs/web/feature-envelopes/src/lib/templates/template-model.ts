import type { TemplateDetailQuery } from '@signatrak/web/data-access';
import type { EditorModel } from '../editor/editor-backend';

export type TemplateDetail = TemplateDetailQuery['template'];
export type TemplateRole = TemplateDetail['roles'][number];

/** FR-05-020: the shared editor steps see roles as recipients and role ids as recipient ids. */
export function editorModelOf(t: TemplateDetail): EditorModel & { routingEnabled: boolean } {
  return {
    id: t.id,
    routingEnabled: t.routingEnabled,
    documents: t.documents,
    recipients: t.roles,
    fields: t.fields.map(({ roleId, ...f }) => ({ ...f, recipientId: roleId })),
    senderFields: t.senderFields.map((f) => ({ ...f, value: null })),
  };
}

/** Navigation state the envelope editor reads to show which fields were dropped (FR-05-033). */
export interface DroppedRolesState {
  droppedRoles?: { key: string; name: string; fieldCount: number }[];
}
