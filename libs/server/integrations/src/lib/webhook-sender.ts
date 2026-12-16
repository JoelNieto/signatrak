import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import {
  webhookDeliveries,
  webhookSubscriptions,
  type Database,
  type WebhookDeliveryRow,
  type WebhookSubscriptionRow,
} from '@signatrak/server/db';
import { DATABASE, EnvelopeSnapshots } from '@signatrak/server/core';
import {
  nextWebhookAttempt,
  shouldDisableWebhook,
  WEBHOOK_DELIVERY_RETENTION_DAYS,
} from '@signatrak/shared/domain';
import { AdminNotices } from './admin-notices';
import { recordIntegrationEvent } from './integration-events';
import { WebhookHttp } from './webhook-http';
import { webhookHeaders } from './webhook-signing';
import { WebhooksService } from './webhooks.service';

/** How long a sender holds a claimed delivery before another may take it. */
const LEASE_MS = 60_000;

export interface WebhookRun {
  delivered: number;
  failed: number;
}

/**
 * FR-08-042..045: sends due deliveries. Rows come from the database trigger
 * (or a test, or a replay); each attempt is signed (D7), sent to an address
 * checked on the spot (BR-08-07), and on failure retried on the FR-08-044
 * schedule. Three days without a success disables the subscription and tells
 * the Admins (FR-08-045).
 */
@Injectable()
export class WebhookSender {
  private readonly logger = new Logger(WebhookSender.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly webhooks: WebhooksService,
    private readonly http: WebhookHttp,
    private readonly snapshots: EnvelopeSnapshots,
    private readonly notices: AdminNotices,
  ) {}

  async runDue(now = new Date(), batch = 20): Promise<WebhookRun> {
    const claimed = await this.claim(now, batch);
    const run: WebhookRun = { delivered: 0, failed: 0 };
    for (const delivery of claimed) {
      try {
        const ok = await this.attempt(delivery);
        if (ok) run.delivered++;
        else run.failed++;
      } catch (error) {
        run.failed++;
        this.logger.error(`Webhook delivery ${delivery.id} crashed: ${String(error)}`);
      }
    }
    return run;
  }

  /** FR-08-046: the log keeps 30 days. */
  async cleanup(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - WEBHOOK_DELIVERY_RETENTION_DAYS * 86_400_000);
    const rows = await this.db
      .delete(webhookDeliveries)
      .where(
        and(lt(webhookDeliveries.createdAt, before), sql`${webhookDeliveries.status} <> 'pending'`),
      )
      .returning({ id: webhookDeliveries.id });
    return rows.length;
  }

  private async claim(now: Date, batch: number): Promise<WebhookDeliveryRow[]> {
    const until = new Date(now.getTime() + LEASE_MS);
    return this.db.transaction(async (tx) => {
      const due = await tx
        .select({ id: webhookDeliveries.id })
        .from(webhookDeliveries)
        .where(
          and(
            eq(webhookDeliveries.status, 'pending'),
            sql`${webhookDeliveries.nextAttemptAt} <= ${now}`,
            or(isNull(webhookDeliveries.lockedUntil), lt(webhookDeliveries.lockedUntil, now)),
          ),
        )
        .orderBy(webhookDeliveries.nextAttemptAt)
        .limit(batch)
        .for('update', { skipLocked: true });
      if (due.length === 0) return [];
      return tx
        .update(webhookDeliveries)
        .set({ lockedUntil: until })
        .where(
          inArray(
            webhookDeliveries.id,
            due.map((d) => d.id),
          ),
        )
        .returning();
    });
  }

  /** One try. True when the endpoint answered 2xx. */
  async attempt(delivery: WebhookDeliveryRow): Promise<boolean> {
    const [sub] = await this.db
      .select()
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.id, delivery.subscriptionId));
    if (!sub) return false;
    if (sub.status !== 'active' && delivery.type !== 'ping') {
      await this.finish(delivery.id, { status: 'failed', lastError: 'subscriptionDisabled' });
      return false;
    }
    const payload = delivery.payload ?? (await this.build(delivery, sub));
    if (!payload) {
      // The draft or test envelope was deleted before the first try.
      await this.finish(delivery.id, { status: 'canceled', lastError: 'envelopeDeleted' });
      return false;
    }

    const started = new Date();
    const body = JSON.stringify(payload);
    const headers = webhookHeaders(
      this.webhooks.secretsOf(sub, started),
      delivery.eventId,
      Math.floor(started.getTime() / 1000),
      body,
    );
    const response = await this.http.post(sub.url, headers, body);
    const now = new Date();
    const ok = response.status !== null && response.status >= 200 && response.status < 300;
    const attempts = delivery.attempts + 1;
    const common = {
      payload,
      attempts,
      lastStatus: response.status,
      lastError: response.error ? response.error.slice(0, 500) : null,
      lastDurationMs: response.durationMs,
      lockedUntil: null,
    };

    if (ok) {
      await this.db.transaction(async (tx) => {
        await tx
          .update(webhookDeliveries)
          .set({ ...common, status: 'delivered', deliveredAt: now, nextAttemptAt: null })
          .where(eq(webhookDeliveries.id, delivery.id));
        await tx
          .update(webhookSubscriptions)
          .set({ failingSince: null, lastSuccessAt: now })
          .where(eq(webhookSubscriptions.id, sub.id));
      });
      return true;
    }

    const next = nextWebhookAttempt(attempts, now);
    const sendAfter = await this.db.transaction(async (tx) => {
      await tx
        .update(webhookDeliveries)
        .set({ ...common, status: next ? 'pending' : 'failed', nextAttemptAt: next })
        .where(eq(webhookDeliveries.id, delivery.id));
      const [locked] = await tx
        .select()
        .from(webhookSubscriptions)
        .where(eq(webhookSubscriptions.id, sub.id))
        .for('update');
      if (!locked || locked.status !== 'active') return null;
      const failingSince = locked.failingSince ?? now;
      if (!shouldDisableWebhook(failingSince, now)) {
        if (!locked.failingSince) {
          await tx
            .update(webhookSubscriptions)
            .set({ failingSince })
            .where(eq(webhookSubscriptions.id, sub.id));
        }
        return null;
      }
      // FR-08-045: disabled, with nothing left queued; re-enabling re-queues nothing.
      await tx
        .update(webhookSubscriptions)
        .set({ status: 'disabled', disabledAt: now, failingSince })
        .where(eq(webhookSubscriptions.id, sub.id));
      await tx
        .update(webhookDeliveries)
        .set({
          status: 'failed',
          lastError: 'subscriptionDisabled',
          nextAttemptAt: null,
          lockedUntil: null,
        })
        .where(
          and(
            eq(webhookDeliveries.subscriptionId, sub.id),
            eq(webhookDeliveries.status, 'pending'),
          ),
        );
      await recordIntegrationEvent(tx, {
        organizationId: sub.organizationId,
        type: 'webhook.disabled',
        actorUserId: null,
        payload: { webhookId: sub.id, url: sub.url, failingSince: failingSince.toISOString() },
      });
      return this.notices.record(tx, {
        organizationId: sub.organizationId,
        kind: 'webhook_disabled',
        subject: sub.url,
      });
    });
    if (sendAfter) await sendAfter();
    return false;
  }

  /** FR-08-043: `{ id, type, createdAt, livemode, data }`, built once and reused by retries. */
  private async build(
    delivery: WebhookDeliveryRow,
    sub: WebhookSubscriptionRow,
  ): Promise<Record<string, unknown> | null> {
    const head = {
      id: delivery.eventId,
      type: delivery.type,
      createdAt: delivery.occurredAt.toISOString(),
      livemode: delivery.livemode,
    };
    if (delivery.type === 'ping') return { ...head, data: { webhookId: sub.id } };
    if (!delivery.envelopeId) return null;
    const envelope = await this.snapshots.snapshot(delivery.organizationId, delivery.envelopeId);
    if (!envelope) return null;
    const recipient = delivery.recipientId
      ? envelope.recipients.find((r) => r.id === delivery.recipientId)
      : undefined;
    return { ...head, data: recipient ? { envelope, recipient } : { envelope } };
  }

  private async finish(
    id: string,
    patch: { status: 'failed' | 'canceled'; lastError: string },
  ): Promise<void> {
    await this.db
      .update(webhookDeliveries)
      .set({ ...patch, nextAttemptAt: null, lockedUntil: null })
      .where(eq(webhookDeliveries.id, id));
  }
}
