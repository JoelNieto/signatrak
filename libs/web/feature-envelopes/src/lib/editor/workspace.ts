import type { EnvelopeWorkspaceQuery } from '@signatrak/web/data-access';

export type Workspace = EnvelopeWorkspaceQuery['envelope'];
export type WorkspaceDocument = Workspace['documents'][number];
export type WorkspaceRecipient = Workspace['recipients'][number];
export type WorkspaceField = Workspace['fields'][number];
export type WorkspaceSenderField = Workspace['senderFields'][number];

/** "datos" shows only when the draft has sender fields (FR-05-060). */
export const STEPS = ['documentos', 'destinatarios', 'campos', 'datos', 'revisar'] as const;
export type Step = (typeof STEPS)[number];
