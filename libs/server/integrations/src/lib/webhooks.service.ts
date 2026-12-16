import { randomUUID } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, gte, sql, type SQL } from 'drizzle-orm';
import {
  memberships,
  webhookDeliveries,
  webhookSubscriptions,
  type Database,
  type DatabaseExecutor,
  type WebhookDeliveryRow,
  type WebhookSubscriptionRow,
} from '@signatrak/server/db';
import {
  DATABASE,
  RuleViolation,
  SERVER_ENV,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import { PayloadCipher } from '@signatrak/server/notifications';
import {
  canManageMembers,
  decodeCursor,
  encodeCursor,
  isUuid,
  isWebhookEvent,
  WEBHOOK_DELIVERY_RETENTION_DAYS,
  WEBHOOK_DESCRIPTION_MAX,
  WEBHOOK_MODES,
  WEBHOOK_SECRET_OVERLAP_MS,
  WEBHOOK_SUBSCRIPTIONS_PER_ORGANIZATION,
  type WebhookEvent,
  type WebhookMode,
} from '@signatrak/shared/domain';
import { recordIntegrationEvent, type RequestInfo } from './integration-events';
import { WebhookHttp } from './webhook-http';
import { generateWebhookSecret } from './webhook-signing';

export type WebhookStatus = 'active' | 'disabled';

export interface WebhookInput {
  url: string;
  description?: string | null;
  /** Empty: every event (FR-08-040). */
  events?: readonly string[];
  modes?: readonly string[];
}

export interface WebhookPatch extends Partial<WebhookInput> {
  status?: WebhookStatus;
}

export interface WebhookView {
  id: string;
  url: string;
  description: string | null;
  events: WebhookEvent[];
  modes: WebhookMode[];
  status: WebhookStatus;
  failingSince: Date | null;
  lastSuccessAt: Date | null;
  disabledAt: Date | null;
  /** FR-08-041: until then the previous secret also signs. */
  previousSecretExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatedWebhook {
  webhook: WebhookView;
  /** FR-08-041: shown once. */
  secret: string;
}

export interface DeliveryPage {
  items: WebhookDeliveryRow[];
  nextCursor: string | null;
}

export function webhookView(row: WebhookSubscriptionRow, now = new Date()): WebhookView {
  const overlap = row.previousSecretExpiresAt && row.previousSecretExpiresAt > now;
  return {
    id: row.id,
    url: row.url,
    description: row.description,
    events: row.events.filter(isWebhookEvent),
    modes: row.modes.filter((m): m is WebhookMode =>
      (WEBHOOK_MODES as readonly string[]).includes(m),
    ),
    status: row.status === 'disabled' ? 'disabled' : 'active',
    failingSince: row.failingSince,
    lastSuccessAt: row.lastSuccessAt,
    disabledAt: row.disabledAt,
    previousSecretExpiresAt: overlap ? row.previousSecretExpiresAt : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * FRD-08 webhook subscriptions (FR-08-040, FR-08-041, FR-08-046): managed by
 * Owners and Admins in Desarrolladores, or by a key with webhooks:manage.
 * Every change is logged (BR-08-08). Secrets are stored encrypted.
 */
@Injectable()
export class WebhooksService {
  private readonly cipher: PayloadCipher;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVER_ENV) env: Pick<ServerEnv, 'WEBHOOK_SECRETS_KEY'>,
    private readonly http: WebhookHttp,
  ) {
    this.cipher = new PayloadCipher(env.WEBHOOK_SECRETS_KEY);
  }

  async list(actor: Actor): Promise<WebhookView[]> {
    await this.requireManager(this.db, actor);
    const rows = await this.db
      .select()
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.organizationId, actor.organizationId))
      .orderBy(desc(webhookSubscriptions.createdAt));
    return rows.map((r) => webhookView(r));
  }

  async get(actor: Actor, id: string): Promise<WebhookView> {
    await this.requireManager(this.db, actor);
    return webhookView(await this.load(this.db, actor, id));
  }

  /** FR-08-040, FR-08-041 */
  async create(
    actor: Actor,
    input: WebhookInput,
    request: RequestInfo = {},
  ): Promise<CreatedWebhook> {
    const clean = await this.clean(input);
    const secret = generateWebhookSecret();
    const row = await this.db.transaction(async (tx) => {
      await this.requireManager(tx, actor);
      // Serializes creations per organization so the limit holds.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`webhooks:${actor.organizationId}`}, 0))`,
      );
      const [{ n }] = await tx
        .select({ n: count() })
        .from(webhookSubscriptions)
        .where(eq(webhookSubscriptions.organizationId, actor.organizationId));
      if (n >= WEBHOOK_SUBSCRIPTIONS_PER_ORGANIZATION) {
        throw new RuleViolation('webhookLimit', { max: WEBHOOK_SUBSCRIPTIONS_PER_ORGANIZATION });
      }
      const id = randomUUID();
      const [created] = await tx
        .insert(webhookSubscriptions)
        .values({
          id,
          organizationId: actor.organizationId,
          url: clean.url as string,
          description: clean.description ?? null,
          events: clean.events ?? [],
          modes: clean.modes ?? [...WEBHOOK_MODES],
          signingSecretEncrypted: this.seal(id, secret),
          createdBy: this.userOf(actor),
        })
        .returning();
      await this.log(tx, actor, 'webhook.created', request, {
        webhookId: id,
        url: created.url,
        events: created.events,
        modes: created.modes,
      });
      return created;
    });
    return { webhook: webhookView(row), secret };
  }

  /** FR-08-040, FR-08-045: change URL, events, modes or status. Re-enabling re-queues nothing. */
  async update(
    actor: Actor,
    id: string,
    patch: WebhookPatch,
    request: RequestInfo = {},
  ): Promise<WebhookView> {
    const clean = await this.clean(patch, true);
    const row = await this.db.transaction(async (tx) => {
      await this.requireManager(tx, actor);
      const current = await this.load(tx, actor, id, true);
      const set: Partial<WebhookSubscriptionRow> = { updatedAt: new Date() };
      if (clean.url !== undefined) set.url = clean.url;
      if (clean.description !== undefined) set.description = clean.description;
      if (clean.events !== undefined) set.events = clean.events;
      if (clean.modes !== undefined) set.modes = clean.modes;
      if (patch.status !== undefined && patch.status !== current.status) {
        if (patch.status !== 'active' && patch.status !== 'disabled') {
          throw new RuleViolation('webhookStatusInvalid');
        }
        set.status = patch.status;
        set.disabledAt = patch.status === 'disabled' ? new Date() : null;
        if (patch.status === 'active') set.failingSince = null;
      }
      const [updated] = await tx
        .update(webhookSubscriptions)
        .set(set)
        .where(eq(webhookSubscriptions.id, current.id))
        .returning();
      await this.log(tx, actor, 'webhook.updated', request, {
        webhookId: id,
        url: updated.url,
        changes: Object.keys(set).filter((k) => k !== 'updatedAt'),
      });
      return updated;
    });
    return webhookView(row);
  }

  async remove(actor: Actor, id: string, request: RequestInfo = {}): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.requireManager(tx, actor);
      const current = await this.load(tx, actor, id, true);
      await tx.delete(webhookSubscriptions).where(eq(webhookSubscriptions.id, current.id));
      await this.log(tx, actor, 'webhook.deleted', request, { webhookId: id, url: current.url });
    });
  }

  /** FR-08-041: a new secret; the old one keeps signing for 24 hours. */
  async rotateSecret(
    actor: Actor,
    id: string,
    request: RequestInfo = {},
    now = new Date(),
  ): Promise<CreatedWebhook> {
    const secret = generateWebhookSecret();
    const row = await this.db.transaction(async (tx) => {
      await this.requireManager(tx, actor);
      const current = await this.load(tx, actor, id, true);
      const [updated] = await tx
        .update(webhookSubscriptions)
        .set({
          signingSecretEncrypted: this.seal(current.id, secret),
          previousSecretEncrypted: current.signingSecretEncrypted,
          previousSecretExpiresAt: new Date(now.getTime() + WEBHOOK_SECRET_OVERLAP_MS),
          updatedAt: now,
        })
        .where(eq(webhookSubscriptions.id, current.id))
        .returning();
      await this.log(tx, actor, 'webhook.secret_rotated', request, {
        webhookId: id,
        url: current.url,
      });
      return updated;
    });
    return { webhook: webhookView(row, now), secret };
  }

  /** FRD-08 `POST /v1/webhooks/{id}/test`: a `ping` now, even to a disabled subscription. */
  async sendTest(actor: Actor, id: string): Promise<WebhookDeliveryRow> {
    await this.requireManager(this.db, actor);
    const sub = await this.load(this.db, actor, id);
    const [row] = await this.db
      .insert(webhookDeliveries)
      .values({
        organizationId: sub.organizationId,
        subscriptionId: sub.id,
        eventId: randomUUID(),
        type: 'ping',
        livemode: actor.kind !== 'api' || actor.mode !== 'test',
        nextAttemptAt: new Date(),
      })
      .returning();
    return row;
  }

  /** FR-08-046: the last 30 days, newest first. */
  async deliveries(
    actor: Actor,
    subscriptionId: string,
    limit: number,
    cursor?: string | null,
    now = new Date(),
  ): Promise<DeliveryPage> {
    await this.requireManager(this.db, actor);
    const sub = await this.load(this.db, actor, subscriptionId);
    const since = new Date(now.getTime() - WEBHOOK_DELIVERY_RETENTION_DAYS * 86_400_000);
    const conditions: SQL[] = [
      eq(webhookDeliveries.subscriptionId, sub.id),
      gte(webhookDeliveries.createdAt, since),
    ];
    if (cursor) {
      const at = decodeCursor(cursor);
      if (!at) throw new RuleViolation('cursorInvalid');
      conditions.push(
        sql`(date_trunc('milliseconds', ${webhookDeliveries.createdAt}), ${webhookDeliveries.id}) < (${at.createdAt.toISOString()}::timestamptz, ${at.id}::uuid)`,
      );
    }
    const rows = await this.db
      .select()
      .from(webhookDeliveries)
      .where(and(...conditions))
      .orderBy(
        desc(sql`date_trunc('milliseconds', ${webhookDeliveries.createdAt})`),
        desc(webhookDeliveries.id),
      )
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

  /** FR-08-046 "Reenviar": the same event (same `webhook-id` and body) sent again now. */
  async replay(
    actor: Actor,
    subscriptionId: string,
    deliveryId: string,
  ): Promise<WebhookDeliveryRow> {
    await this.requireManager(this.db, actor);
    const sub = await this.load(this.db, actor, subscriptionId);
    if (!isUuid(deliveryId)) throw new NotFoundException();
    const [original] = await this.db
      .select()
      .from(webhookDeliveries)
      .where(
        and(eq(webhookDeliveries.id, deliveryId), eq(webhookDeliveries.subscriptionId, sub.id)),
      );
    if (!original) throw new NotFoundException();
    const [row] = await this.db
      .insert(webhookDeliveries)
      .values({
        organizationId: original.organizationId,
        subscriptionId: original.subscriptionId,
        eventId: original.eventId,
        type: original.type,
        envelopeId: original.envelopeId,
        recipientId: original.recipientId,
        livemode: original.livemode,
        payload: original.payload,
        occurredAt: original.occurredAt,
        nextAttemptAt: new Date(),
      })
      .returning();
    return row;
  }

  /** FR-08-041: the secrets that sign now, current first. */
  secretsOf(row: WebhookSubscriptionRow, now = new Date()): string[] {
    const secrets = [this.open(row.id, row.signingSecretEncrypted)];
    if (
      row.previousSecretEncrypted &&
      row.previousSecretExpiresAt &&
      row.previousSecretExpiresAt > now
    ) {
      secrets.push(this.open(row.id, row.previousSecretEncrypted));
    }
    return secrets;
  }

  /* ───────────── Internals ───────────── */

  private seal(subscriptionId: string, secret: string): string {
    return this.cipher.encrypt(subscriptionId, secret).toString('base64');
  }

  private open(subscriptionId: string, sealed: string): string {
    return this.cipher.decrypt<string>(subscriptionId, Buffer.from(sealed, 'base64'));
  }

  private async clean(
    input: Partial<WebhookInput>,
    partial = false,
  ): Promise<
    Partial<WebhookInput> & {
      events?: string[];
      modes?: string[];
      description?: string | null;
    }
  > {
    const out: { url?: string; description?: string | null; events?: string[]; modes?: string[] } =
      {};
    if (input.url !== undefined || !partial) {
      const url = (input.url ?? '').trim();
      const problem = await this.http.urlProblem(url);
      if (problem) throw new RuleViolation(problem);
      out.url = url;
    }
    if (input.description !== undefined) {
      const description = input.description?.trim() || null;
      if (description && description.length > WEBHOOK_DESCRIPTION_MAX) {
        throw new RuleViolation('webhookDescriptionTooLong', { max: WEBHOOK_DESCRIPTION_MAX });
      }
      out.description = description;
    }
    if (input.events !== undefined) {
      const events = [...new Set(input.events)];
      const unknown = events.find((e) => !isWebhookEvent(e));
      if (unknown) throw new RuleViolation('webhookEventUnknown', { event: unknown });
      out.events = events;
    }
    if (input.modes !== undefined) {
      const modes = [...new Set(input.modes)];
      if (
        modes.length === 0 ||
        modes.some((m) => !(WEBHOOK_MODES as readonly string[]).includes(m))
      ) {
        throw new RuleViolation('webhookModesInvalid');
      }
      out.modes = modes;
    }
    return out;
  }

  private async load(
    db: DatabaseExecutor,
    actor: Actor,
    id: string,
    forUpdate = false,
  ): Promise<WebhookSubscriptionRow> {
    if (!isUuid(id)) throw new NotFoundException();
    const query = db
      .select()
      .from(webhookSubscriptions)
      .where(
        and(
          eq(webhookSubscriptions.id, id),
          eq(webhookSubscriptions.organizationId, actor.organizationId),
        ),
      );
    const [row] = forUpdate ? await query.for('update') : await query;
    if (!row) throw new NotFoundException();
    return row;
  }

  /** Members: Owners and Admins, re-read (FR-08-040). Keys: the scope was checked by the guard (D3). */
  private async requireManager(db: DatabaseExecutor, actor: Actor): Promise<void> {
    if (actor.kind === 'api') return;
    const [row] = await db
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, actor.organizationId),
          eq(memberships.userId, actor.userId),
        ),
      );
    if (!row) throw new NotFoundException();
    if (!canManageMembers(row.role)) throw new ForbiddenException();
  }

  private userOf(actor: Actor): string {
    if (actor.kind === 'member') return actor.userId;
    if (!actor.sendAsUserId) throw new NotFoundException();
    return actor.sendAsUserId;
  }

  private log(
    db: DatabaseExecutor,
    actor: Actor,
    type: 'webhook.created' | 'webhook.updated' | 'webhook.deleted' | 'webhook.secret_rotated',
    request: RequestInfo,
    payload: Record<string, unknown>,
  ) {
    return recordIntegrationEvent(db, {
      organizationId: actor.organizationId,
      type,
      actorUserId: actor.kind === 'member' ? actor.userId : null,
      request,
      payload: actor.kind === 'api' ? { ...payload, apiKeyId: actor.apiKeyId } : payload,
    });
  }
}
