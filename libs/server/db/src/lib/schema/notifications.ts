import { customType, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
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
