import type { EnvelopeWorkspaceQuery } from '@signatrak/web/data-access';

export type Workspace = EnvelopeWorkspaceQuery['envelope'];
export type WorkspaceDocument = Workspace['documents'][number];
export type WorkspaceRecipient = Workspace['recipients'][number];
export type WorkspaceField = Workspace['fields'][number];
export type WorkspaceSenderField = Workspace['senderFields'][number];

export const STEPS = ['documentos', 'destinatarios', 'campos', 'revisar'] as const;
export type Step = (typeof STEPS)[number];
