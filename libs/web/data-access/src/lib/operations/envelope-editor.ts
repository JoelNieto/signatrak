import { inject, Injectable } from '@angular/core';
import { QueryClient, queryOptions } from '@tanstack/angular-query';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { Variables } from 'graphql-request';
import { graphql } from '../gql';
import type {
  CorrectRecipientInput,
  FieldInput,
  RecipientInput,
  RecipientPatchInput,
  SenderFieldInput,
  SenderValueInput,
  UpdateEnvelopeInput,
} from '../gql/graphql';
import { DATA_ACCESS_CONFIG } from '../config';
import { RestError } from '../errors';
import { GraphqlClient } from '../graphql-client';
import { queryKeys } from '../query-keys';
import { SessionState } from '../session-state';

/** Everything the editor and the detail page show (FR-03-033, FR-03-050). */
const EnvelopeWorkspaceQuery = graphql(`
  query EnvelopeWorkspace($id: ID!) {
    envelope(id: $id) {
      id
      title
      subject
      message
      status
      senderId
      routingEnabled
      expiryDays
      expiresAt
      reminderEnabled
      reminderIntervalDays
      sentAt
      completedAt
      voidedAt
      voidReason
      lastActivityAt
      sourceTemplateId
      sourceTemplateName
      draftDeletesAt
      allowedActions
      canSign
      sendIssues {
        code
        recipientId
        nombre
        email
        min
        max
        key
        campo
        caracteres
      }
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
      recipients {
        id
        type
        name
        email
        phone
        routingOrder
        verificationMethod
        status
        colour
        sentAt
        viewedAt
        signedAt
        declinedAt
        declineReason
        lastReminderAt
        deliveryStatus
      }
      fields {
        id
        documentId
        recipientId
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
        value
      }
      auditTrail {
        id
        type
        occurredAt
        actorKind
        actorName
        ip
        userAgent
        recipientId
      }
      auditChainValid
      sealing {
        status
        sealedAt
        verificationCode
      }
    }
  }
`);

const PageImageQuery = graphql(`
  query PageImage($documentId: ID!, $page: Int!) {
    pageImageUrl(documentId: $documentId, page: $page)
  }
`);

const RecipientSuggestionsQuery = graphql(`
  query RecipientSuggestions($query: String!) {
    recipientSuggestions(query: $query) {
      name
      email
    }
  }
`);

const CreateEnvelope = graphql(`
  mutation CreateDraft($input: CreateEnvelopeInput) {
    createEnvelope(input: $input) {
      id
    }
  }
`);
const UpdateEnvelope = graphql(`
  mutation UpdateEnvelope($id: ID!, $input: UpdateEnvelopeInput!) {
    updateEnvelope(id: $id, input: $input) {
      id
    }
  }
`);
const DeleteDraft = graphql(`
  mutation DeleteDraft($id: ID!) {
    deleteDraft(id: $id)
  }
`);
const SetRouting = graphql(`
  mutation SetRoutingEnabled($envelopeId: ID!, $enabled: Boolean!) {
    setRoutingEnabled(envelopeId: $envelopeId, enabled: $enabled) {
      id
    }
  }
`);
const ReorderDocuments = graphql(`
  mutation ReorderDocuments($envelopeId: ID!, $documentIds: [ID!]!) {
    reorderDocuments(envelopeId: $envelopeId, documentIds: $documentIds) {
      id
    }
  }
`);
const RenameDocument = graphql(`
  mutation RenameDocument($id: ID!, $name: String!) {
    renameDocument(id: $id, name: $name) {
      id
    }
  }
`);
const RemoveDocument = graphql(`
  mutation RemoveDocument($id: ID!) {
    removeDocument(id: $id) {
      id
    }
  }
`);
const AddRecipient = graphql(`
  mutation AddRecipient($envelopeId: ID!, $input: RecipientInput!) {
    addRecipient(envelopeId: $envelopeId, input: $input) {
      id
    }
  }
`);
const AddSelf = graphql(`
  mutation AddSelfAsSigner($envelopeId: ID!) {
    addSelfAsSigner(envelopeId: $envelopeId) {
      id
    }
  }
`);
const UpdateRecipient = graphql(`
  mutation UpdateRecipient($id: ID!, $input: RecipientPatchInput!) {
    updateRecipient(id: $id, input: $input) {
      id
    }
  }
`);
const RemoveRecipient = graphql(`
  mutation RemoveRecipient($id: ID!) {
    removeRecipient(id: $id) {
      id
    }
  }
`);
const UpsertFields = graphql(`
  mutation UpsertFields($envelopeId: ID!, $fields: [FieldInput!]!) {
    upsertFields(envelopeId: $envelopeId, fields: $fields) {
      id
    }
  }
`);
const UpsertSenderFields = graphql(`
  mutation UpsertSenderFields($envelopeId: ID!, $fields: [SenderFieldInput!]!) {
    upsertSenderFields(envelopeId: $envelopeId, fields: $fields) {
      id
      key
    }
  }
`);
const SetSenderFieldValues = graphql(`
  mutation SetSenderFieldValues($envelopeId: ID!, $values: [SenderValueInput!]!) {
    setSenderFieldValues(envelopeId: $envelopeId, values: $values) {
      id
    }
  }
`);
const DeleteFields = graphql(`
  mutation DeleteFields($envelopeId: ID!, $ids: [ID!]!) {
    deleteFields(envelopeId: $envelopeId, ids: $ids)
  }
`);
const SendEnvelope = graphql(`
  mutation SendEnvelope($id: ID!, $idempotencyKey: String!) {
    sendEnvelope(id: $id, idempotencyKey: $idempotencyKey) {
      notified
    }
  }
`);
const RemindRecipient = graphql(`
  mutation RemindRecipient($id: ID!) {
    remindRecipient(id: $id) {
      id
    }
  }
`);
const CorrectRecipient = graphql(`
  mutation CorrectRecipient($id: ID!, $input: CorrectRecipientInput!) {
    correctRecipient(id: $id, input: $input) {
      id
    }
  }
`);
const ExtendExpiry = graphql(`
  mutation ExtendExpiry($id: ID!, $date: String!) {
    extendExpiry(id: $id, date: $date) {
      id
    }
  }
`);
const VoidEnvelope = graphql(`
  mutation VoidEnvelope($id: ID!, $reason: String!) {
    voidEnvelope(id: $id, reason: $reason) {
      id
    }
  }
`);
const SealedDownloadUrl = graphql(`
  mutation SealedDownloadUrl($envelopeId: ID!, $part: SealedPart!) {
    sealedDownloadUrl(envelopeId: $envelopeId, part: $part)
  }
`);
const DuplicateEnvelope = graphql(`
  mutation DuplicateEnvelope($id: ID!) {
    duplicateEnvelope(id: $id) {
      id
    }
  }
`);

/**
 * Reads for the envelope workspace (editor and detail page). Inject once, call
 * inside `injectQuery(() => ...)`.
 */
@Injectable({ providedIn: 'root' })
export class EnvelopeWorkspaceQueries {
  private readonly client = inject(GraphqlClient);

  workspace(id: string) {
    return queryOptions({
      queryKey: [...queryKeys.envelopes.detail(id), 'workspace'] as const,
      queryFn: () => this.client.request(EnvelopeWorkspaceQuery, { id }),
    });
  }

  /** Signed URLs live a few minutes: refetch well before they expire. */
  pageImage(documentId: string, page: number) {
    return queryOptions({
      queryKey: queryKeys.documents.page(documentId, page),
      queryFn: () => this.client.request(PageImageQuery, { documentId, page }),
      staleTime: 60_000,
      gcTime: 120_000,
    });
  }

  recipientSuggestions(query: string) {
    return queryOptions({
      queryKey: queryKeys.recipientSuggestions(query),
      queryFn: () => this.client.request(RecipientSuggestionsQuery, { query }),
      enabled: query.trim().length >= 2,
      staleTime: 60_000,
    });
  }
}

/**
 * Envelope commands (FRD-03 mutations). Each refreshes the envelope's queries
 * and the list once it succeeds. Errors carry a reason code: show them with
 * `describeError`.
 */
@Injectable({ providedIn: 'root' })
export class EnvelopeCommands {
  private readonly client = inject(GraphqlClient);
  private readonly queryClient = inject(QueryClient);
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly session = inject(SessionState);

  private async run<TResult, TVariables extends Variables>(
    envelopeId: string | null,
    document: TypedDocumentNode<TResult, TVariables>,
    variables: TVariables,
  ): Promise<TResult> {
    const result = await this.client.request(document, variables);
    await this.refresh(envelopeId);
    return result;
  }

  /** Refetches an envelope (or only the lists when null). */
  async refresh(envelopeId: string | null): Promise<void> {
    await Promise.all([
      envelopeId
        ? this.queryClient.invalidateQueries({ queryKey: queryKeys.envelopes.detail(envelopeId) })
        : undefined,
      this.queryClient.invalidateQueries({ queryKey: queryKeys.envelopes.lists() }),
    ]);
  }

  async createDraft(title?: string): Promise<string> {
    const { createEnvelope } = await this.run(null, CreateEnvelope, { input: { title } });
    return createEnvelope.id;
  }
  update(id: string, input: UpdateEnvelopeInput) {
    return this.run(id, UpdateEnvelope, { id, input });
  }
  deleteDraft(id: string) {
    return this.run(null, DeleteDraft, { id });
  }
  setRoutingEnabled(envelopeId: string, enabled: boolean) {
    return this.run(envelopeId, SetRouting, { envelopeId, enabled });
  }
  reorderDocuments(envelopeId: string, documentIds: string[]) {
    return this.run(envelopeId, ReorderDocuments, { envelopeId, documentIds });
  }
  renameDocument(envelopeId: string, id: string, name: string) {
    return this.run(envelopeId, RenameDocument, { id, name });
  }
  removeDocument(envelopeId: string, id: string) {
    return this.run(envelopeId, RemoveDocument, { id });
  }
  addRecipient(envelopeId: string, input: RecipientInput) {
    return this.run(envelopeId, AddRecipient, { envelopeId, input });
  }
  addSelfAsSigner(envelopeId: string) {
    return this.run(envelopeId, AddSelf, { envelopeId });
  }
  updateRecipient(envelopeId: string, id: string, input: RecipientPatchInput) {
    return this.run(envelopeId, UpdateRecipient, { id, input });
  }
  removeRecipient(envelopeId: string, id: string) {
    return this.run(envelopeId, RemoveRecipient, { id });
  }
  /** Not followed by a refetch: the field editor owns its state while open. */
  async upsertFields(envelopeId: string, fields: FieldInput[]): Promise<string[]> {
    const { upsertFields } = await this.client.request(UpsertFields, { envelopeId, fields });
    return upsertFields.map((f) => f.id);
  }
  /**
   * FR-05-050..052: sender field placements; returns each saved field's id and
   * key in request order. Not followed by a refetch, like `upsertFields`.
   */
  async upsertSenderFields(
    envelopeId: string,
    fields: SenderFieldInput[],
  ): Promise<{ id: string; key: string }[]> {
    const r = await this.client.request(UpsertSenderFields, { envelopeId, fields });
    return r.upsertSenderFields;
  }
  /** FR-05-054: the sender's values by key; blank clears one. */
  setSenderFieldValues(envelopeId: string, values: SenderValueInput[]) {
    return this.run(envelopeId, SetSenderFieldValues, { envelopeId, values });
  }
  async deleteFields(envelopeId: string, ids: string[]): Promise<number> {
    const { deleteFields } = await this.client.request(DeleteFields, { envelopeId, ids });
    return deleteFields;
  }
  async send(id: string, idempotencyKey: string): Promise<number> {
    const { sendEnvelope } = await this.run(id, SendEnvelope, { id, idempotencyKey });
    return sendEnvelope.notified;
  }
  remind(envelopeId: string, recipientId: string) {
    return this.run(envelopeId, RemindRecipient, { id: recipientId });
  }
  correctRecipient(envelopeId: string, recipientId: string, input: CorrectRecipientInput) {
    return this.run(envelopeId, CorrectRecipient, { id: recipientId, input });
  }
  extendExpiry(id: string, date: string) {
    return this.run(id, ExtendExpiry, { id, date });
  }
  void(id: string, reason: string) {
    return this.run(id, VoidEnvelope, { id, reason });
  }
  /** FR-06-050: a short-lived URL of the sealed PDF, the certificate or both (audited). */
  async sealedDownloadUrl(
    envelopeId: string,
    part: 'documents' | 'certificate' | 'all',
  ): Promise<string> {
    const { sealedDownloadUrl } = await this.client.request(SealedDownloadUrl, {
      envelopeId,
      part,
    });
    return sealedDownloadUrl;
  }

  /** FR-06-006: the audit trail as a CSV file, with the name the server gives it. */
  async auditCsv(envelopeId: string): Promise<{ fileName: string; file: Blob }> {
    const res = await fetch(
      `${this.config.restUrl}/envelopes/${encodeURIComponent(envelopeId)}/audit.csv`,
      { credentials: 'include' },
    );
    if (res.status === 401) this.session.expired(); // AC-01-11
    if (!res.ok) throw new RestError(res.status, await res.json().catch(() => ({})));
    const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get('content-disposition') ?? '');
    return {
      fileName: name ? decodeURIComponent(name[1]) : 'auditoria.csv',
      file: await res.blob(),
    };
  }

  async duplicate(id: string): Promise<string> {
    const { duplicateEnvelope } = await this.run(null, DuplicateEnvelope, { id });
    return duplicateEnvelope.id;
  }
}
