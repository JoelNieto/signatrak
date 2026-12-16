import { inject, Injectable } from '@angular/core';
import {
  DATA_ACCESS_CONFIG,
  DocumentUploads,
  EnvelopeCommands,
  EnvelopeWorkspaceQueries,
  TemplateCommands,
  TemplateQueries,
  type FieldInput,
  type RegisteredDocument,
  type SenderFieldInput,
  type SenderValueInput,
} from '@signatrak/web/data-access';
import type { WorkspaceDocument, WorkspaceField, WorkspaceSenderField } from './workspace';

/**
 * What the Documentos and Campos steps edit: a draft envelope, or a template
 * whose roles stand in for recipients (FRD-05 decision 7: one editor for both).
 */
export interface EditorModel {
  id: string;
  documents: readonly WorkspaceDocument[];
  recipients: readonly {
    id: string;
    type: 'signer' | 'cc';
    name: string;
    routingOrder: number;
    colour?: string | null;
  }[];
  fields: readonly WorkspaceField[];
  /** FR-05-050: sender fields; `value` is always null on a template. */
  senderFields: readonly WorkspaceSenderField[];
}

/** The calls those steps make; each editor page provides its own. */
export abstract class EditorBackend {
  abstract refresh(id: string): Promise<void>;
  abstract upload(id: string, file: File): Promise<RegisteredDocument>;
  abstract reorderDocuments(id: string, documentIds: string[]): Promise<unknown>;
  abstract renameDocument(id: string, documentId: string, name: string): Promise<unknown>;
  abstract removeDocument(id: string, documentId: string): Promise<unknown>;
  /** Fields refer to recipients by `recipientId`, which is the role id for templates. */
  abstract upsertFields(id: string, fields: FieldInput[]): Promise<string[]>;
  /** FR-05-050..052: each saved field's id and key, in request order. */
  abstract upsertSenderFields(
    id: string,
    fields: SenderFieldInput[],
  ): Promise<{ id: string; key: string }[]>;
  /** An envelope holds the sender's values (FR-05-054); a template only their defaults. */
  abstract readonly holdsSenderValues: boolean;
  abstract setSenderValues(id: string, values: SenderValueInput[]): Promise<unknown>;
  abstract deleteFields(id: string, ids: string[]): Promise<number>;
  abstract pageImage(
    documentId: string,
    page: number,
  ): ReturnType<EnvelopeWorkspaceQueries['pageImage']>;
  /** FR-03-028: where the PDF preview of one document is served (REST, session cookie). */
  abstract previewPdfUrl(id: string, documentId: string): string;
}

function previewUrl(
  base: string,
  owner: 'envelopes' | 'templates',
  id: string,
  documentId: string,
) {
  return `${base}/${owner}/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}/preview`;
}

@Injectable()
export class EnvelopeEditorBackend extends EditorBackend {
  private readonly commands = inject(EnvelopeCommands);
  private readonly queries = inject(EnvelopeWorkspaceQueries);
  private readonly files = inject(DocumentUploads);
  private readonly config = inject(DATA_ACCESS_CONFIG);

  refresh(id: string) {
    return this.commands.refresh(id);
  }
  upload(id: string, file: File) {
    return this.files.upload(id, file);
  }
  reorderDocuments(id: string, documentIds: string[]) {
    return this.commands.reorderDocuments(id, documentIds);
  }
  renameDocument(id: string, documentId: string, name: string) {
    return this.commands.renameDocument(id, documentId, name);
  }
  removeDocument(id: string, documentId: string) {
    return this.commands.removeDocument(id, documentId);
  }
  upsertFields(id: string, fields: FieldInput[]) {
    return this.commands.upsertFields(id, fields);
  }
  upsertSenderFields(id: string, fields: SenderFieldInput[]) {
    return this.commands.upsertSenderFields(id, fields);
  }
  readonly holdsSenderValues = true;
  setSenderValues(id: string, values: SenderValueInput[]) {
    return this.commands.setSenderFieldValues(id, values);
  }
  deleteFields(id: string, ids: string[]) {
    return this.commands.deleteFields(id, ids);
  }
  pageImage(documentId: string, page: number) {
    return this.queries.pageImage(documentId, page);
  }
  previewPdfUrl(id: string, documentId: string) {
    return previewUrl(this.config.restUrl, 'envelopes', id, documentId);
  }
}

@Injectable()
export class TemplateEditorBackend extends EditorBackend {
  private readonly commands = inject(TemplateCommands);
  private readonly queries = inject(TemplateQueries);
  private readonly files = inject(DocumentUploads);
  private readonly config = inject(DATA_ACCESS_CONFIG);

  refresh(id: string) {
    return this.commands.refresh(id);
  }
  upload(id: string, file: File) {
    return this.files.uploadToTemplate(id, file);
  }
  reorderDocuments(id: string, documentIds: string[]) {
    return this.commands.reorderDocuments(id, documentIds);
  }
  renameDocument(id: string, documentId: string, name: string) {
    return this.commands.renameDocument(id, documentId, name);
  }
  removeDocument(id: string, documentId: string) {
    return this.commands.removeDocument(id, documentId);
  }
  upsertFields(id: string, fields: FieldInput[]) {
    return this.commands.upsertFields(
      id,
      fields.map(({ recipientId, ...f }) => ({ ...f, roleId: recipientId })),
    );
  }
  upsertSenderFields(id: string, fields: SenderFieldInput[]) {
    return this.commands.upsertSenderFields(id, fields);
  }
  readonly holdsSenderValues = false;
  setSenderValues(): Promise<unknown> {
    return Promise.reject(new Error('A template holds no sender values, only defaults'));
  }
  deleteFields(id: string, ids: string[]) {
    return this.commands.deleteFields(id, ids);
  }
  pageImage(documentId: string, page: number) {
    return this.queries.pageImage(documentId, page) as unknown as ReturnType<
      EnvelopeWorkspaceQueries['pageImage']
    >;
  }
  previewPdfUrl(id: string, documentId: string) {
    return previewUrl(this.config.restUrl, 'templates', id, documentId);
  }
}
