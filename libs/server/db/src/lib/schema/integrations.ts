import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { API_KEY_MODES } from '@signatrak/shared/domain';
import { id, timestamps, ts } from './columns';
import { organizations, users } from './accounts';

export const apiKeyMode = pgEnum('api_key_mode', API_KEY_MODES);

/**
 * FRD-08. Only the prefix and an HMAC of the secret under API_KEY_PEPPER are
 * stored (FR-08-002). `sendAsUserId` is the member the key acts for (D2).
 */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    mode: apiKeyMode('mode').notNull().default('live'),
    prefix: text('prefix').notNull(),
    secretHash: text('secret_hash').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    sendAsUserId: uuid('send_as_user_id')
      .notNull()
      .references(() => users.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    lastUsedAt: ts('last_used_at'),
    revokedAt: ts('revoked_at'),
    /** FR-08-006: when Admins were told the send-as member can no longer send; cleared on a new sender. */
    senderInactiveNotifiedAt: ts('sender_inactive_notified_at'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('api_keys_prefix_uq').on(t.prefix),
    index('api_keys_org_idx').on(t.organizationId, t.createdAt),
  ],
);

/** FRD-08. */
/**
 * FRD-08 webhooks (FR-08-040, FR-08-041, FR-08-045). Secrets are stored
 * encrypted under WEBHOOK_SECRETS_KEY; after a rotation the previous secret
 * keeps signing until `previousSecretExpiresAt`. `events` empty means every
 * event; `modes` holds 'test', 'live' or both.
 */
export const webhookSubscriptions = pgTable(
  'webhook_subscriptions',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    url: text('url').notNull(),
    description: text('description'),
    events: jsonb('events').$type<string[]>().notNull().default([]),
    modes: jsonb('modes').$type<string[]>().notNull().default(['test', 'live']),
    signingSecretEncrypted: text('signing_secret_encrypted').notNull(),
    previousSecretEncrypted: text('previous_secret_encrypted'),
    previousSecretExpiresAt: ts('previous_secret_expires_at'),
    /** 'active' or 'disabled' (FR-08-045). */
    status: text('status').notNull().default('active'),
    /** Set by the first failure after a success; cleared by the next success. */
    failingSince: ts('failing_since'),
    lastSuccessAt: ts('last_success_at'),
    disabledAt: ts('disabled_at'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (t) => [index('webhook_subscriptions_org_idx').on(t.organizationId)],
);

/**
 * FR-08-042..046: one row per event and subscription. A database trigger adds
 * the rows in the same transaction as the audit event or envelope insert, so
 * a rolled-back change never fires a webhook; the sender job claims due rows.
 * `payload` is built at the first attempt and reused by every retry. Kept 30
 * days. `envelopeId` has no foreign key: test envelopes and drafts are deleted.
 */
export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => webhookSubscriptions.id, { onDelete: 'cascade' }),
    /** `webhook-id`: one event, the same in every subscription and retry. */
    eventId: uuid('event_id').notNull(),
    type: text('type').notNull(),
    envelopeId: uuid('envelope_id'),
    recipientId: uuid('recipient_id'),
    livemode: boolean('livemode').notNull().default(true),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    /** 'pending', 'delivered', 'failed' (retries spent or subscription disabled) or 'canceled'. */
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastStatus: integer('last_status'),
    lastError: text('last_error'),
    lastDurationMs: integer('last_duration_ms'),
    nextAttemptAt: ts('next_attempt_at'),
    /** A sender holds the row until then; another may take it after. */
    lockedUntil: ts('locked_until'),
    deliveredAt: ts('delivered_at'),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('webhook_deliveries_due_idx').on(t.status, t.nextAttemptAt),
    index('webhook_deliveries_subscription_idx').on(t.subscriptionId, t.createdAt),
    index('webhook_deliveries_created_idx').on(t.createdAt),
  ],
);

/**
 * FR-08-064. Stored responses for Idempotency-Key replay on the public API,
 * per key: two keys of one organization may reuse the same value.
 * A row with no response is a request still running (`lockedUntil`).
 */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    apiKeyId: uuid('api_key_id')
      .notNull()
      .references(() => apiKeys.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    lockedUntil: ts('locked_until'),
    expiresAt: ts('expires_at').notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('idempotency_keys_api_key_uq').on(t.apiKeyId, t.key),
    index('idempotency_keys_expires_idx').on(t.expiresAt),
  ],
);

/**
 * BR-08-08. Append-only log of key and webhook changes, shown on the
 * Desarrolladores page. Not hash-chained: it is not envelope evidence.
 */
export const integrationEvents = pgTable(
  'integration_events',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    type: text('type').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    ip: text('ip'),
    userAgent: text('user_agent'),
    payload: jsonb('payload').notNull().default({}),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [index('integration_events_org_idx').on(t.organizationId, t.occurredAt)],
);

/**
 * FR-08-065. Per-key request counters in fixed one-minute windows, shared by
 * every API instance. Rows older than an hour are deleted.
 */
export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    apiKeyId: uuid('api_key_id')
      .notNull()
      .references(() => apiKeys.id, { onDelete: 'cascade' }),
    bucket: text('bucket').notNull(),
    windowStart: ts('window_start').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [
    uniqueIndex('rate_limit_buckets_uq').on(t.apiKeyId, t.bucket, t.windowStart),
    index('rate_limit_buckets_window_idx').on(t.windowStart),
  ],
);
