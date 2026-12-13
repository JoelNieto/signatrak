import { index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps, ts } from './columns';
import { organizations } from './accounts';

/** FRD-08. Only the prefix and a hash of the secret are stored. */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: text('name').notNull(),
    prefix: text('prefix').notNull(),
    secretHash: text('secret_hash').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default([]),
    lastUsedAt: ts('last_used_at'),
    revokedAt: ts('revoked_at'),
    ...timestamps,
  },
  (t) => [uniqueIndex('api_keys_prefix_uq').on(t.prefix)],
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

/** FRD-08. Stored responses for Idempotency-Key replay on the public API. */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: text('response_status'),
    responseBody: jsonb('response_body'),
    expiresAt: ts('expires_at').notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex('idempotency_keys_org_key_uq').on(t.organizationId, t.key)],
);
