import { inject, Injectable } from '@angular/core';
import { QueryClient, queryOptions } from '@tanstack/angular-query';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { Variables } from 'graphql-request';
import { graphql } from '../gql';
import type {
  SenderFieldInput,
  TemplateFieldInput,
  TemplateFilterInput,
  TemplateRoleInput,
  TemplateRolePatchInput,
  UpdateTemplateInput,
  UseTemplateInput,
} from '../gql/graphql';
import { GraphqlClient } from '../graphql-client';
import { queryKeys } from '../query-keys';

/** FR-05-040: the Plantillas list. */
const TemplateListQuery = graphql(`
  query TemplateList($filter: TemplateFilterInput) {
    templates(filter: $filter) {
      id
      name
      description
      shared
      ownerId
      ownerName
      updatedAt
      timesUsed
      documentCount
      gaps
      canEdit
      roleSummaries {
        id
        key
        name
        type
      }
    }
  }
`);

/** Everything the template editor and the "Usar plantilla" dialog show. */
const TemplateDetailQuery = graphql(`
  query TemplateDetail($id: ID!) {
    template(id: $id) {
      id
      name
      description
      shared
      ownerId
      ownerName
      defaultSubject
      defaultMessage
      expiryDays
      reminderEnabled
      reminderIntervalDays
      routingEnabled
      timesUsed
      updatedAt
      documentCount
      gaps
      canEdit
      documents {
        id
        name
        order
        pageCount
        pages {
          width
          height
        }
        hasExistingSignatures
      }
      roles {
        id
        key
        name
        type
        routingOrder
        verificationMethod
        fixedName
        fixedEmail
        fixedPhone
        colour
      }
      fields {
        id
        documentId
        roleId
        type
        page
        x
        y
        width
        height
        required
        label
        placeholder
        maxLength
        style {
          colour
          bold
          italic
          size
          align
          font
        }
        options
      }
      senderFields {
        id
        documentId
        key
        type
        page
        x
        y
        width
        height
        label
        required
        placeholder
        maxLength
        style {
          colour
          bold
          italic
          size
          align
          font
        }
        multiline
        minValue
        maxValue
        decimals
        options
        defaultValue
      }
    }
  }
`);

const TemplatePageImageQuery = graphql(`
  query TemplatePageImage($documentId: ID!, $page: Int!) {
    templatePageImageUrl(documentId: $documentId, page: $page)
  }
`);

const CreateTemplate = graphql(`
  mutation CreateTemplate($input: CreateTemplateInput!) {
    createTemplate(input: $input)
  }
`);
const UpdateTemplate = graphql(`
  mutation UpdateTemplate($id: ID!, $input: UpdateTemplateInput!) {
    updateTemplate(id: $id, input: $input)
  }
`);
const RenameTemplateDocument = graphql(`
  mutation RenameTemplateDocument($id: ID!, $name: String!) {
    renameTemplateDocument(id: $id, name: $name)
  }
`);
const RemoveTemplateDocument = graphql(`
  mutation RemoveTemplateDocument($id: ID!) {
    removeTemplateDocument(id: $id)
  }
`);
const ReorderTemplateDocuments = graphql(`
  mutation ReorderTemplateDocuments($templateId: ID!, $documentIds: [ID!]!) {
    reorderTemplateDocuments(templateId: $templateId, documentIds: $documentIds)
  }
`);
const AddTemplateRole = graphql(`
  mutation AddTemplateRole($templateId: ID!, $input: TemplateRoleInput!) {
    addTemplateRole(templateId: $templateId, input: $input)
  }
`);
const UpdateTemplateRole = graphql(`
  mutation UpdateTemplateRole($id: ID!, $input: TemplateRolePatchInput!) {
    updateTemplateRole(id: $id, input: $input)
  }
`);
const RemoveTemplateRole = graphql(`
  mutation RemoveTemplateRole($id: ID!) {
    removeTemplateRole(id: $id)
  }
`);
const UpsertTemplateFields = graphql(`
  mutation UpsertTemplateFields($templateId: ID!, $fields: [TemplateFieldInput!]!) {
    upsertTemplateFields(templateId: $templateId, fields: $fields)
  }
`);
const UpsertTemplateSenderFields = graphql(`
  mutation UpsertTemplateSenderFields($templateId: ID!, $fields: [SenderFieldInput!]!) {
    upsertTemplateSenderFields(templateId: $templateId, fields: $fields) {
      id
      key
    }
  }
`);
const DeleteTemplateFields = graphql(`
  mutation DeleteTemplateFields($templateId: ID!, $ids: [ID!]!) {
    deleteTemplateFields(templateId: $templateId, ids: $ids)
  }
`);
const SetTemplateShared = graphql(`
  mutation SetTemplateShared($id: ID!, $shared: Boolean!) {
    setTemplateShared(id: $id, shared: $shared)
  }
`);
const DuplicateTemplate = graphql(`
  mutation DuplicateTemplate($id: ID!) {
    duplicateTemplate(id: $id)
  }
`);
const SaveEnvelopeAsTemplate = graphql(`
  mutation SaveEnvelopeAsTemplate($envelopeId: ID!, $input: CreateTemplateInput!) {
    saveEnvelopeAsTemplate(envelopeId: $envelopeId, input: $input)
  }
`);
const DeleteTemplate = graphql(`
  mutation DeleteTemplate($id: ID!) {
    deleteTemplate(id: $id)
  }
`);
const UseTemplate = graphql(`
  mutation UseTemplate($id: ID!, $input: UseTemplateInput!) {
    useTemplate(id: $id, input: $input) {
      envelopeId
      droppedRoles {
        key
        name
        fieldCount
      }
    }
  }
`);

/** FRD-05 reads. Call inside `injectQuery(() => ...)`. */
@Injectable({ providedIn: 'root' })
export class TemplateQueries {
  private readonly client = inject(GraphqlClient);

  list(filter: TemplateFilterInput) {
    return queryOptions({
      queryKey: queryKeys.templates.list(filter),
      queryFn: () => this.client.request(TemplateListQuery, { filter }),
    });
  }

  detail(id: string) {
    return queryOptions({
      queryKey: queryKeys.templates.detail(id),
      queryFn: () => this.client.request(TemplateDetailQuery, { id }),
    });
  }

  /** Signed URLs live a few minutes: refetch well before they expire. */
  pageImage(documentId: string, page: number) {
    return queryOptions({
      queryKey: queryKeys.templates.page(documentId, page),
      queryFn: async () => {
        const r = await this.client.request(TemplatePageImageQuery, { documentId, page });
        return { pageImageUrl: r.templatePageImageUrl };
      },
      staleTime: 60_000,
      gcTime: 120_000,
    });
  }
}

/** FRD-05 mutations; each refreshes the template and the lists once it succeeds. */
@Injectable({ providedIn: 'root' })
export class TemplateCommands {
  private readonly client = inject(GraphqlClient);
  private readonly queryClient = inject(QueryClient);

  private async run<TResult, TVariables extends Variables>(
    templateId: string | null,
    document: TypedDocumentNode<TResult, TVariables>,
    variables: TVariables,
  ): Promise<TResult> {
    const result = await this.client.request(document, variables);
    await this.refresh(templateId);
    return result;
  }

  async refresh(templateId: string | null): Promise<void> {
    await Promise.all([
      templateId
        ? this.queryClient.invalidateQueries({ queryKey: queryKeys.templates.detail(templateId) })
        : undefined,
      this.queryClient.invalidateQueries({ queryKey: queryKeys.templates.lists() }),
    ]);
  }

  async create(name: string, description?: string | null): Promise<string> {
    const r = await this.run(null, CreateTemplate, { input: { name, description } });
    return r.createTemplate;
  }
  update(id: string, input: UpdateTemplateInput) {
    return this.run(id, UpdateTemplate, { id, input });
  }
  renameDocument(templateId: string, id: string, name: string) {
    return this.run(templateId, RenameTemplateDocument, { id, name });
  }
  removeDocument(templateId: string, id: string) {
    return this.run(templateId, RemoveTemplateDocument, { id });
  }
  reorderDocuments(templateId: string, documentIds: string[]) {
    return this.run(templateId, ReorderTemplateDocuments, { templateId, documentIds });
  }
  addRole(templateId: string, input: TemplateRoleInput) {
    return this.run(templateId, AddTemplateRole, { templateId, input });
  }
  updateRole(templateId: string, id: string, input: TemplateRolePatchInput) {
    return this.run(templateId, UpdateTemplateRole, { id, input });
  }
  removeRole(templateId: string, id: string) {
    return this.run(templateId, RemoveTemplateRole, { id });
  }
  /** Not followed by a refetch: the field editor owns its state while open. */
  async upsertFields(templateId: string, fields: TemplateFieldInput[]): Promise<string[]> {
    const r = await this.client.request(UpsertTemplateFields, { templateId, fields });
    return r.upsertTemplateFields;
  }
  /** FR-05-050..052: like the envelope's; each saved field's id and key in request order. */
  async upsertSenderFields(
    templateId: string,
    fields: SenderFieldInput[],
  ): Promise<{ id: string; key: string }[]> {
    const r = await this.client.request(UpsertTemplateSenderFields, { templateId, fields });
    return r.upsertTemplateSenderFields;
  }
  async deleteFields(templateId: string, ids: string[]): Promise<number> {
    const r = await this.client.request(DeleteTemplateFields, { templateId, ids });
    return r.deleteTemplateFields;
  }
  setShared(id: string, shared: boolean) {
    return this.run(id, SetTemplateShared, { id, shared });
  }
  async duplicate(id: string): Promise<string> {
    return (await this.run(null, DuplicateTemplate, { id })).duplicateTemplate;
  }
  /** FR-05-002 */
  async saveFromEnvelope(envelopeId: string, name: string): Promise<string> {
    const r = await this.run(null, SaveEnvelopeAsTemplate, { envelopeId, input: { name } });
    return r.saveEnvelopeAsTemplate;
  }
  async delete(id: string): Promise<void> {
    await this.run(null, DeleteTemplate, { id });
    this.queryClient.removeQueries({ queryKey: queryKeys.templates.detail(id) });
  }
  /** FR-05-031: the new draft's id and the roles left empty. */
  async use(id: string, input: UseTemplateInput) {
    const r = await this.run(id, UseTemplate, { id, input });
    await this.queryClient.invalidateQueries({ queryKey: queryKeys.envelopes.lists() });
    return r.useTemplate;
  }
}
