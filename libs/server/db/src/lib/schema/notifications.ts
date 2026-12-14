import {
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, ts } from './columns';
import { organizations, users } from './accounts';
import { envelopes, recipients } from './envelopes';
import { notificationChannel, notificationStatus } from './enums';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/**
 * FRD-07: one row per notification, written in the transaction of the change
 * that caused it (FR-07-001). The pg-boss job that sends it carries only the
 * row id. BR-07-01: the payload holds signing links and codes, so it is stored
 * encrypted and wiped once the provider accepts the message or it fails.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id').references(() => envelopes.id),
    recipientId: uuid('recipient_id').references(() => recipients.id),
    userId: uuid('user_id').references(() => users.id),
    kind: text('kind').notNull(),
    audience: text('audience'),
    channel: notificationChannel('channel').notNull().default('email'),
    /** Email address or E.164 phone. */
    toAddress: text('to_address').notNull(),
    payloadEncrypted: bytea('payload_encrypted'),
    status: notificationStatus('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    providerMessageId: text('provider_message_id'),
    lastError: text('last_error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    sentAt: ts('sent_at'),
    deliveredAt: ts('delivered_at'),
  },
  (t) => [
    uniqueIndex('notifications_provider_message_uq').on(t.providerMessageId),
    index('notifications_envelope_idx').on(t.envelopeId, t.createdAt),
    index('notifications_status_idx').on(t.status, t.createdAt),
  ],
);

/**
 * BR-07-05: addresses that hard-bounced or complained are not emailed again,
 * by any organization, until `expiresAt`. Codes the signer asks for still go.
 */
export const emailSuppressions = pgTable('email_suppressions', {
  /** Lower case (BR-03-06). */
  email: text('email').primaryKey(),
  reason: notificationStatus('reason').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
});

/**
 * FR-07-050: the member's bell. One item per notice to the envelope's sender,
 * kept even when the email is turned off (FR-07-053). `params` holds what the
 * item shows (title, signer name, address); never links or codes. Items older
 * than 90 days are deleted (FR-07-051).
 */
export const inAppNotifications = pgTable(
  'in_app_notifications',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    envelopeId: uuid('envelope_id').references(() => envelopes.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    params: jsonb('params').$type<Record<string, string>>().notNull().default({}),
    readAt: ts('read_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('in_app_notifications_user_idx').on(t.userId, t.organizationId, t.createdAt),
    index('in_app_notifications_created_idx').on(t.createdAt),
  ],
);
