import {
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
    ...timestamps,
  },
  (t) => [
    uniqueIndex('api_keys_prefix_uq').on(t.prefix),
    index('api_keys_org_idx').on(t.organizationId, t.createdAt),
  ],
);

/** FRD-08. */
export const webhookSubscriptions = pgTable(
  'webhook_subscriptions',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    url: text('url').notNull(),
    events: jsonb('events').$type<string[]>().notNull().default([]),
    signingSecretEncrypted: text('signing_secret_encrypted').notNull(),
    status: text('status').notNull().default('active'),
    ...timestamps,
  },
  (t) => [index('webhook_subscriptions_org_idx').on(t.organizationId)],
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
