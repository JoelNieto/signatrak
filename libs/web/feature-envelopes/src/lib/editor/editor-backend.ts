import { inject, Injectable } from '@angular/core';
import {
  DocumentUploads,
  EnvelopeCommands,
  EnvelopeWorkspaceQueries,
  TemplateCommands,
  TemplateQueries,
  type FieldInput,
  type RegisteredDocument,
} from '@signatrak/web/data-access';
import type { WorkspaceDocument, WorkspaceField } from './workspace';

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
  abstract deleteFields(id: string, ids: string[]): Promise<number>;
  abstract pageImage(
    documentId: string,
    page: number,
  ): ReturnType<EnvelopeWorkspaceQueries['pageImage']>;
}

@Injectable()
export class EnvelopeEditorBackend extends EditorBackend {
  private readonly commands = inject(EnvelopeCommands);
  private readonly queries = inject(EnvelopeWorkspaceQueries);
  private readonly files = inject(DocumentUploads);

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
  deleteFields(id: string, ids: string[]) {
    return this.commands.deleteFields(id, ids);
  }
  pageImage(documentId: string, page: number) {
    return this.queries.pageImage(documentId, page);
  }
}

@Injectable()
export class TemplateEditorBackend extends EditorBackend {
  private readonly commands = inject(TemplateCommands);
  private readonly queries = inject(TemplateQueries);
  private readonly files = inject(DocumentUploads);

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
  deleteFields(id: string, ids: string[]) {
    return this.commands.deleteFields(id, ids);
  }
  pageImage(documentId: string, page: number) {
    return this.queries.pageImage(documentId, page) as unknown as ReturnType<
      EnvelopeWorkspaceQueries['pageImage']
    >;
  }
}
