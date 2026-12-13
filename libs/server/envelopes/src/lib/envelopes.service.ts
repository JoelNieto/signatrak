import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import {
  documents,
  envelopes,
  fields,
  recipients,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type FieldRow,
  type RecipientRow,
} from '@signatrak/server/db';
import { DATABASE, RuleViolation, type Actor } from '@signatrak/server/core';
import { isUuid, LIMITS } from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import { filterConditions, visibleTo, type EnvelopeListFilter } from './envelope-filters';

export interface Page {
  page: number;
  pageSize: number;
}

export interface EnvelopePage {
  items: EnvelopeRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateDraftInput {
  /** Blank: "Sobre sin título" until the first document names it (FR-03-007). */
  title?: string;
}

const MAX_PAGE_SIZE = 100;

export const UNTITLED_ENVELOPE = translate('envelope.untitled');

/**
 * Envelope reads and writes. Transport-agnostic: GraphQL, REST and MCP all call
 * this. Every method takes the Actor and scopes by organization (XR-03); an
 * envelope from another organization is reported as not found (AC-03-14).
 */
@Injectable()
export class EnvelopesService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async list(actor: Actor, filter: EnvelopeListFilter, page: Page): Promise<EnvelopePage> {
    const pageSize = Math.min(Math.max(page.pageSize, 1), MAX_PAGE_SIZE);
    const pageNumber = Math.max(page.page, 1);
    const where = and(...filterConditions(actor, filter));

    const [items, [{ total }]] = await Promise.all([
      this.db
        .select()
        .from(envelopes)
        .where(where)
        .orderBy(desc(envelopes.lastActivityAt), desc(envelopes.id))
        .limit(pageSize)
        .offset((pageNumber - 1) * pageSize),
      this.db.select({ total: count() }).from(envelopes).where(where),
    ]);
    return { items, total, page: pageNumber, pageSize };
  }

  async get(actor: Actor, id: string): Promise<EnvelopeRow> {
    if (!isUuid(id)) throw new NotFoundException();
    const [row] = await this.db
      .select()
      .from(envelopes)
      .where(and(visibleTo(actor), eq(envelopes.id, id)))
      .limit(1);
    if (!row) throw new NotFoundException();
    return row;
  }

  /**
   * FR-03-001: an empty draft; documents are added afterwards.
   *
   * Not audited here: drafts can be deleted (FR-03-057) but the audit trail is
   * append-only (XR-05), and "the audit trail starts at send". `envelope.created`
   * is written as the first event of the send, carrying the creation time.
   */
  async createDraft(actor: Actor, input: CreateDraftInput): Promise<EnvelopeRow> {
    if (actor.kind !== 'member') {
      throw new RuleViolation('apiCreatesFromTemplate'); // FRD-08
    }
    const title = input.title?.trim() || UNTITLED_ENVELOPE;
    if (title.length > LIMITS.maxTitleLength) {
      throw new RuleViolation('titleTooLong', { max: LIMITS.maxTitleLength });
    }
    const [row] = await this.db
      .insert(envelopes)
      .values({ organizationId: actor.organizationId, senderId: actor.userId, title })
      .returning();
    return row;
  }

  /* Batch loaders for nested GraphQL fields. Callers have already passed `get`/`list`,
     and every query is still scoped by organization as a second line of defence. */

  documentsFor(organizationId: string, envelopeIds: readonly string[]): Promise<DocumentRow[]> {
    return this.db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, organizationId),
          inArray(documents.envelopeId, [...envelopeIds]),
        ),
      )
      .orderBy(asc(documents.order));
  }

  recipientsFor(organizationId: string, envelopeIds: readonly string[]): Promise<RecipientRow[]> {
    return this.db
      .select()
      .from(recipients)
      .where(
        and(
          eq(recipients.organizationId, organizationId),
          inArray(recipients.envelopeId, [...envelopeIds]),
        ),
      )
      .orderBy(asc(recipients.routingOrder), asc(recipients.createdAt));
  }

  fieldsFor(organizationId: string, envelopeIds: readonly string[]): Promise<FieldRow[]> {
    return this.db
      .select()
      .from(fields)
      .where(
        and(
          eq(fields.organizationId, organizationId),
          inArray(fields.envelopeId, [...envelopeIds]),
        ),
      )
      .orderBy(asc(fields.page));
  }
}
