import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import {
  documents,
  envelopes,
  fields,
  notifications,
  organizations,
  recipients,
  users,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type FieldRow,
  type RecipientRow,
} from '@signatrak/server/db';
import { DATABASE, RuleViolation, type Actor } from '@signatrak/server/core';
import {
  envelopeDefaultsFrom,
  isUuid,
  LIMITS,
  readOrganizationSettings,
  type NotificationStatus,
} from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import {
  filterConditions,
  QUICK_FILTERS,
  visibleTo,
  type EnvelopeListFilter,
  type QuickFilter,
} from './envelope-filters';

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

/** How many envelopes each sidebar view holds (FR-03-061 quick filters, plus all). */
export type EnvelopeCounts = Record<QuickFilter | 'all', number>;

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

  /**
   * Counts for the sidebar's envelope views. Each count uses the same rules as
   * the list's quick filter, so a count always matches the list it opens (XR-03).
   */
  async counts(actor: Actor): Promise<EnvelopeCounts> {
    const views: (QuickFilter | undefined)[] = [undefined, ...QUICK_FILTERS];
    const totals = await Promise.all(
      views.map(async (quick) => {
        const [{ total }] = await this.db
          .select({ total: count() })
          .from(envelopes)
          .where(and(...filterConditions(actor, { quick })));
        return total;
      }),
    );
    const [all, ...rest] = totals;
    return {
      all,
      ...(Object.fromEntries(QUICK_FILTERS.map((q, i) => [q, rest[i]])) as Record<
        QuickFilter,
        number
      >),
    };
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
    // FR-02-021, BR-02-08: a new draft starts from the organization's defaults.
    const [org] = await this.db
      .select({ settings: organizations.settings })
      .from(organizations)
      .where(eq(organizations.id, actor.organizationId));
    const defaults = envelopeDefaultsFrom(readOrganizationSettings(org?.settings));
    const [row] = await this.db
      .insert(envelopes)
      .values({ organizationId: actor.organizationId, senderId: actor.userId, title, ...defaults })
      .returning();
    return row;
  }

  /**
   * FR-03-012: people the organization has sent to before, matching the start
   * of the email or any part of the name. Most recently used first.
   */
  async recipientSuggestions(
    actor: Actor,
    query: string,
  ): Promise<{ name: string; email: string }[]> {
    const q = query.trim().toLowerCase();
    if (q.length < 2 || q.length > 100) return [];
    const like = q.replace(/[\\%_]/g, (c) => `\\${c}`);
    const rows = await this.db
      .selectDistinctOn([recipients.email], {
        name: recipients.name,
        email: recipients.email,
        lastUsed: recipients.createdAt,
      })
      .from(recipients)
      .where(
        and(
          eq(recipients.organizationId, actor.organizationId),
          or(ilike(recipients.email, `${like}%`), ilike(recipients.name, `%${like}%`)),
        ),
      )
      .orderBy(recipients.email, desc(recipients.createdAt))
      .limit(50);
    return rows
      .sort((a, b) => b.lastUsed.getTime() - a.lastUsed.getTime())
      .slice(0, 10)
      .map(({ name, email }) => ({ name, email }));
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

  /**
   * FR-03-064 / FR-04-004: of `envelopeIds`, those the member must sign now:
   * they are a signer whose turn has started and who has not finished, and the
   * envelope is Enviado or Visto. Matched by the member's email, as the
   * ceremony does. API clients never sign.
   */
  async signableBy(actor: Actor, envelopeIds: readonly string[]): Promise<Set<string>> {
    if (actor.kind !== 'member' || envelopeIds.length === 0) return new Set();
    const rows = await this.db
      .select({ envelopeId: recipients.envelopeId })
      .from(recipients)
      .innerJoin(envelopes, eq(envelopes.id, recipients.envelopeId))
      .innerJoin(users, eq(users.email, recipients.email))
      .where(
        and(
          eq(recipients.organizationId, actor.organizationId),
          inArray(recipients.envelopeId, [...envelopeIds]),
          eq(users.id, actor.userId),
          eq(recipients.type, 'signer'),
          inArray(recipients.status, ['sent', 'viewed']),
          inArray(envelopes.status, ['sent', 'viewed']),
        ),
      );
    return new Set(rows.map((r) => r.envelopeId));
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

  /**
   * FR-07-021, FR-07-022: the status of each recipient's latest signing request
   * or reminder email, scoped to the organization (XR-03).
   */
  async deliveryFor(
    organizationId: string,
    recipientIds: readonly string[],
  ): Promise<Map<string, NotificationStatus>> {
    if (recipientIds.length === 0) return new Map();
    const rows = await this.db
      .selectDistinctOn([notifications.recipientId], {
        recipientId: notifications.recipientId,
        status: notifications.status,
      })
      .from(notifications)
      .where(
        and(
          eq(notifications.organizationId, organizationId),
          inArray(notifications.recipientId, [...recipientIds]),
          inArray(notifications.kind, ['signing_request', 'reminder']),
          eq(notifications.channel, 'email'),
        ),
      )
      .orderBy(notifications.recipientId, desc(notifications.createdAt));
    return new Map(rows.map((r) => [r.recipientId ?? '', r.status]));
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
