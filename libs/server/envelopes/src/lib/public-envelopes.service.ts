import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import {
  auditEvents,
  documents,
  envelopes,
  fields,
  recipients,
  type AuditEventRow,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type FieldRow,
  type RecipientRow,
  users,
} from '@signatrak/server/db';
import {
  DATABASE,
  EnvelopeSnapshots,
  RuleViolation,
  StateConflict,
  StorageService,
  type Actor,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import {
  activeSigners,
  decodeCursor,
  encodeCursor,
  isUuid,
  type EnvelopeStatus,
  type PublicEnvelope,
} from '@signatrak/shared/domain';
import { envelopeObject } from './public-objects';
import { auditActorFor } from './envelope-access';
import { visibleTo } from './envelope-filters';
import { createHash, randomUUID } from 'node:crypto';
import { DraftEditorService, type UpdateEnvelopeInput } from './draft-editor.service';
import { EnvelopeLifecycleService } from './envelope-lifecycle.service';
import type { SenderValueInput } from './sender-fields';
import { TemplateUseService, type RoleFill } from './templates/template-use.service';
import { newestFirst, olderThan } from './list-cursor';

/** FRD-08 `GET /v1/envelopes` filters. */
export interface PublicEnvelopeFilter {
  statuses?: EnvelopeStatus[];
  templateId?: string;
  senderId?: string;
  createdAfter?: Date;
  updatedAfter?: Date;
  metadata?: { key: string; value: string };
}

export interface PublicEnvelopePage {
  items: EnvelopeRow[];
  nextCursor: string | null;
}

/** What the public envelope object holds besides the envelope row. */
export interface EnvelopeParts {
  documents: DocumentRow[];
  recipients: RecipientRow[];
  /** FR-05-050: sender fields, by key. */
  senderFields: FieldRow[];
}

/** FRD-08 `POST /v1/envelopes` (D5): a draft from a template, optionally sent at once. */
export interface PublicCreateInput {
  templateId: string;
  fills: RoleFill[];
  fields?: readonly SenderValueInput[];
  settings?: UpdateEnvelopeInput;
  metadata?: Record<string, string>;
  confirmSignerAndCopy?: boolean;
  send?: boolean;
  /** The request's Idempotency-Key, reused as the send key (FR-03-042). */
  idempotencyKey?: string | null;
}

export interface PublicUpdateInput extends UpdateEnvelopeInput {
  fields?: readonly SenderValueInput[];
}

/** FR-03-042 wants 8 to 200 characters; any Idempotency-Key (up to 255) maps into that. */
export function sendKeyFor(idempotencyKey: string | null | undefined): string {
  return idempotencyKey
    ? `api:${createHash('sha256').update(idempotencyKey).digest('hex')}`
    : `api:${randomUUID()}`;
}

export interface DownloadRequest {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Reads the public API needs on top of the app's services (FRD-08
 * "Endpoints"): cursor lists, whole envelope objects, the audit trail, the
 * original documents and "remind everyone due". Scoped like everything else
 * through `visibleTo` (XR-03, D4).
 */
@Injectable()
export class PublicEnvelopesService extends EnvelopeSnapshots {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly lifecycle: EnvelopeLifecycleService,
    private readonly drafts: DraftEditorService,
    private readonly templateUse: TemplateUseService,
  ) {
    super();
  }

  /** FR-08-043: the envelope as `GET /v1/envelopes/{id}` returns it, for a webhook. */
  async snapshot(organizationId: string, envelopeId: string): Promise<PublicEnvelope | null> {
    const [row] = await this.db
      .select()
      .from(envelopes)
      .where(and(eq(envelopes.organizationId, organizationId), eq(envelopes.id, envelopeId)));
    if (!row) return null;
    const [objects] = await this.objects(organizationId, [row]);
    return objects;
  }

  /** Whole public objects for envelope rows of one organization (FRD-08 "Envelope objects"). */
  async objects(organizationId: string, rows: readonly EnvelopeRow[]): Promise<PublicEnvelope[]> {
    const [parts, names] = await Promise.all([
      this.partsOf(
        organizationId,
        rows.map((r) => r.id),
      ),
      this.senderNames(rows.map((r) => r.senderId)),
    ]);
    return rows.map((r) =>
      envelopeObject(
        r,
        parts.get(r.id) ?? { documents: [], recipients: [], senderFields: [] },
        names.get(r.senderId) ?? '',
      ),
    );
  }

  /**
   * BR-08-02, BR-08-04: copies the template (FR-05-031), applies the request's
   * settings and, with `send`, sends with the app's checks. Any failure removes
   * the new draft, so a refused request leaves nothing behind.
   */
  async create(actor: Actor, input: PublicCreateInput): Promise<EnvelopeRow> {
    const { envelope } = await this.templateUse.use(actor, input.templateId, {
      fills: input.fills,
      fields: input.fields,
      metadata: input.metadata,
      confirmSignerAndCopy: input.confirmSignerAndCopy,
    });
    try {
      const settings = input.settings ?? {};
      let row = envelope;
      if (Object.values(settings).some((v) => v !== undefined)) {
        row = await this.drafts.updateEnvelope(actor, envelope.id, settings);
      }
      if (input.send) {
        row = (await this.lifecycle.send(actor, envelope.id, sendKeyFor(input.idempotencyKey)))
          .envelope;
      }
      return row;
    } catch (error) {
      await this.drafts.deleteDraft(actor, envelope.id).catch(() => undefined);
      throw error;
    }
  }

  /** FRD-08 `PATCH /v1/envelopes/{id}`: a draft's settings, metadata and sender values. */
  async update(actor: Actor, envelopeId: string, input: PublicUpdateInput): Promise<EnvelopeRow> {
    const { fields: values, ...settings } = input;
    if (values?.length) await this.drafts.setSenderFieldValues(actor, envelopeId, values);
    return this.drafts.updateEnvelope(actor, envelopeId, settings);
  }

  /**
   * FRD-08 `PATCH /v1/envelopes/{id}/recipients/{recipientId}`: a draft's
   * recipient is edited; a sent one is corrected (FR-03-053).
   */
  async correctRecipient(
    actor: Actor,
    envelopeId: string,
    recipientId: string,
    patch: { name?: string; email?: string; phone?: string | null },
  ): Promise<RecipientRow> {
    const envelope = await this.get(actor, envelopeId);
    if (!isUuid(recipientId)) throw new NotFoundException();
    const [current] = await this.db
      .select({ id: recipients.id })
      .from(recipients)
      .where(and(eq(recipients.envelopeId, envelope.id), eq(recipients.id, recipientId)));
    if (!current) throw new NotFoundException();
    if (envelope.status === 'draft') {
      return this.drafts.updateRecipient(actor, recipientId, patch);
    }
    return this.lifecycle.correctRecipient(actor, recipientId, patch);
  }

  /** FR-08-061: newest first, by creation time then id. */
  async list(
    actor: Actor,
    filter: PublicEnvelopeFilter,
    limit: number,
    cursor?: string | null,
  ): Promise<PublicEnvelopePage> {
    const conditions: SQL[] = [visibleTo(actor)];
    if (filter.statuses?.length) conditions.push(inArray(envelopes.status, filter.statuses));
    if (filter.templateId) {
      if (!isUuid(filter.templateId)) return { items: [], nextCursor: null };
      conditions.push(eq(envelopes.sourceTemplateId, filter.templateId));
    }
    if (filter.senderId) {
      if (!isUuid(filter.senderId)) return { items: [], nextCursor: null };
      conditions.push(eq(envelopes.senderId, filter.senderId));
    }
    if (filter.createdAfter) conditions.push(gt(envelopes.createdAt, filter.createdAfter));
    if (filter.updatedAfter) conditions.push(gt(envelopes.updatedAt, filter.updatedAfter));
    if (filter.metadata) {
      conditions.push(
        sql`${envelopes.metadata} @> ${JSON.stringify({ [filter.metadata.key]: filter.metadata.value })}::jsonb`,
      );
    }
    if (cursor) {
      const at = decodeCursor(cursor);
      if (!at) throw new RuleViolation('cursorInvalid');
      conditions.push(olderThan(envelopes.createdAt, envelopes.id, at));
    }
    const rows = await this.db
      .select()
      .from(envelopes)
      .where(and(...conditions))
      .orderBy(...newestFirst(envelopes.createdAt, envelopes.id))
      .limit(limit + 1);
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items,
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt, id: last.id })
          : null,
    };
  }

  async get(actor: Actor, envelopeId: string): Promise<EnvelopeRow> {
    if (!isUuid(envelopeId)) throw new NotFoundException();
    const [row] = await this.db
      .select()
      .from(envelopes)
      .where(and(visibleTo(actor), eq(envelopes.id, envelopeId)));
    if (!row) throw new NotFoundException();
    return row;
  }

  /** Documents, recipients and sender fields for several envelopes in three queries. */
  parts(actor: Actor, envelopeIds: readonly string[]): Promise<Map<string, EnvelopeParts>> {
    return this.partsOf(actor.organizationId, envelopeIds);
  }

  private async partsOf(
    org: string,
    envelopeIds: readonly string[],
  ): Promise<Map<string, EnvelopeParts>> {
    const out = new Map<string, EnvelopeParts>(
      envelopeIds.map((id) => [id, { documents: [], recipients: [], senderFields: [] }]),
    );
    if (envelopeIds.length === 0) return out;
    const ids = [...envelopeIds];
    const [docs, people, senderFields] = await Promise.all([
      this.db
        .select()
        .from(documents)
        .where(and(eq(documents.organizationId, org), inArray(documents.envelopeId, ids)))
        .orderBy(asc(documents.order)),
      this.db
        .select()
        .from(recipients)
        .where(and(eq(recipients.organizationId, org), inArray(recipients.envelopeId, ids)))
        .orderBy(asc(recipients.routingOrder), asc(recipients.createdAt)),
      this.db
        .select()
        .from(fields)
        .where(
          and(
            eq(fields.organizationId, org),
            inArray(fields.envelopeId, ids),
            eq(fields.filledBy, 'sender'),
          ),
        )
        .orderBy(asc(fields.createdAt)),
    ]);
    for (const d of docs) out.get(d.envelopeId)?.documents.push(d);
    for (const r of people) out.get(r.envelopeId)?.recipients.push(r);
    for (const f of senderFields) out.get(f.envelopeId)?.senderFields.push(f);
    return out;
  }

  /** Names of the senders, for the `sender` object (BR-08-03). */
  async senderNames(userIds: readonly string[]): Promise<Map<string, string>> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, ids));
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** FRD-06 trail, oldest first, as stored. */
  async auditTrail(actor: Actor, envelopeId: string): Promise<AuditEventRow[]> {
    const envelope = await this.get(actor, envelopeId);
    return this.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.organizationId, envelope.organizationId),
          eq(auditEvents.envelopeId, envelope.id),
        ),
      )
      .orderBy(asc(auditEvents.seq));
  }

  /**
   * A short-lived URL for one document as uploaded (XR-06). The sealed result
   * is one combined PDF per envelope: `GET /v1/envelopes/{id}/download`.
   */
  async originalDocumentUrl(
    actor: Actor,
    envelopeId: string,
    documentId: string,
    request: DownloadRequest = {},
  ): Promise<string> {
    if (!isUuid(documentId)) throw new NotFoundException();
    const doc = await this.db.transaction(async (tx) => {
      const [envelope] = await tx
        .select()
        .from(envelopes)
        .where(and(visibleTo(actor), eq(envelopes.id, envelopeId)));
      if (!envelope) throw new NotFoundException();
      const [doc] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.envelopeId, envelope.id), eq(documents.id, documentId)));
      if (!doc) throw new NotFoundException();
      // Drafts have no trail yet (FRD-03: it starts at send).
      if (envelope.status !== 'draft') {
        await this.audit.record(tx, {
          organizationId: envelope.organizationId,
          envelopeId: envelope.id,
          type: 'document.downloaded',
          actor: auditActorFor(actor),
          ip: request.ip ?? null,
          userAgent: request.userAgent ?? null,
          payload: { kind: 'original', documentId: doc.id },
        });
      }
      return doc;
    });
    return this.storage.presignDownload(doc.storageKey, `${doc.name}.pdf`);
  }

  /**
   * FRD-08 `POST /v1/envelopes/{id}/remind`: reminds every signer whose turn
   * it is, with the app's own rules (FR-03-052). Nobody due is a conflict.
   */
  async remindDue(actor: Actor, envelopeId: string, now = new Date()): Promise<RecipientRow[]> {
    const envelope = await this.get(actor, envelopeId);
    const people = await this.db
      .select()
      .from(recipients)
      .where(eq(recipients.envelopeId, envelope.id));
    const due = activeSigners(people, envelope.routingEnabled).filter(
      (r) => r.status === 'sent' || r.status === 'viewed',
    );
    if (due.length === 0) throw new StateConflict('nobodyToRemind');
    const reminded: RecipientRow[] = [];
    let lastError: unknown = null;
    for (const r of due) {
      try {
        reminded.push(await this.lifecycle.remind(actor, r.id, now));
      } catch (error) {
        lastError = error;
      }
    }
    if (reminded.length === 0 && lastError) throw lastError;
    return reminded;
  }
}
