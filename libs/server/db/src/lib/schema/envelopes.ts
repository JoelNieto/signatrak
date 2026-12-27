import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { LIMITS, type FieldStyle } from '@signatrak/shared/domain';
import { id, timestamps, ts } from './columns';
import {
  envelopeStatus,
  fieldFiller,
  fieldType,
  recipientStatus,
  recipientType,
  verificationMethod,
} from './enums';
import { organizations, users } from './accounts';
import { templates } from './templates';
import { apiKeys } from './integrations';

/**
 * FRD-03. Every table below carries organization_id so tenant scoping (XR-03)
 * is a single predicate on every query, without joins back to envelopes.
 */
export const envelopes = pgTable(
  'envelopes',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    title: text('title').notNull(),
    subject: text('subject'),
    message: text('message'),
    status: envelopeStatus('status').notNull().default('draft'),
    routingEnabled: boolean('routing_enabled').notNull().default(false),
    expiryDays: integer('expiry_days').notNull().default(LIMITS.defaultExpiryDays),
    expiresAt: ts('expires_at'),
    reminderEnabled: boolean('reminder_enabled').notNull().default(true),
    reminderIntervalDays: integer('reminder_interval_days')
      .notNull()
      .default(LIMITS.defaultReminderIntervalDays),
    /** Idempotency key of the send request (FR-03-042). */
    sendIdempotencyKey: text('send_idempotency_key'),
    sentAt: ts('sent_at'),
    completedAt: ts('completed_at'),
    voidedAt: ts('voided_at'),
    voidReason: text('void_reason'),
    /** FR-05-031; cleared when the template is deleted (FR-05-043). */
    sourceTemplateId: uuid('source_template_id').references(() => templates.id, {
      onDelete: 'set null',
    }),
    /** FR-05-043: still shown once the template is gone. */
    sourceTemplateName: text('source_template_name'),
    /** FRD-08 D4: false for envelopes made with a test key; test and live never mix. */
    livemode: boolean('livemode').notNull().default(true),
    /** FRD-08: up to 20 string pairs the integrator stores and gets back in webhooks. */
    metadata: jsonb('metadata').$type<Record<string, string>>().notNull().default({}),
    /** FRD-08 BR-08-03: the API key that created it, if any. */
    createdByApiKeyId: uuid('created_by_api_key_id').references(() => apiKeys.id),
    lastActivityAt: ts('last_activity_at').notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    index('envelopes_org_activity_idx').on(t.organizationId, t.lastActivityAt),
    index('envelopes_org_sender_idx').on(t.organizationId, t.senderId),
    index('envelopes_org_status_idx').on(t.organizationId, t.status),
    uniqueIndex('envelopes_send_key_uq').on(t.organizationId, t.sendIdempotencyKey),
    // FR-08-061: the public list pages by creation time, then id.
    index('envelopes_org_created_idx').on(t.organizationId, t.livemode, t.createdAt, t.id),
  ],
);

export interface PageSize {
  /** PDF points */
  width: number;
  height: number;
}

export const documents = pgTable(
  'documents',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    order: integer('order').notNull(),
    storageKey: text('storage_key').notNull(),
    sizeBytes: integer('size_bytes'),
    pageCount: integer('page_count'),
    pages: jsonb('pages').$type<PageSize[]>(),
    /** SHA-256 hex of the uploaded original (FR-03-003). */
    originalHash: text('original_hash'),
    /** SHA-256 hex of the stored file (the original with forms flattened, FR-03-005). */
    contentHash: text('content_hash'),
    /** SHA-256 hex at send (FR-03-041). */
    hashAtSend: text('hash_at_send'),
    /** FRD-06 (FR-06-011): SHA-256 hex of the document with its fields flattened, before joining. */
    completedSha256: text('completed_sha256'),
    hasExistingSignatures: boolean('has_existing_signatures').notNull().default(false),
    processedAt: ts('processed_at'),
    ...timestamps,
  },
  (t) => [index('documents_envelope_idx').on(t.envelopeId, t.order)],
);

export const recipients = pgTable(
  'recipients',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id, { onDelete: 'cascade' }),
    type: recipientType('type').notNull(),
    /** FR-08-024: the template role this recipient fills, when the envelope came from a template. */
    roleKey: text('role_key'),
    name: text('name').notNull(),
    /** Normalized to lower case (BR-03-06). */
    email: text('email').notNull(),
    /** E.164 (BR-03-06). */
    phone: text('phone'),
    routingOrder: integer('routing_order').notNull().default(1),
    verificationMethod: verificationMethod('verification_method').notNull().default('email'),
    status: recipientStatus('status').notNull().default('pending'),
    /** SHA-256 of the signer's access token; the token itself is never stored. */
    accessTokenHash: text('access_token_hash'),
    /** Incremented on correction so old links fail (FR-03-053). */
    tokenVersion: integer('token_version').notNull().default(1),
    colour: text('colour'),
    sentAt: ts('sent_at'),
    viewedAt: ts('viewed_at'),
    signedAt: ts('signed_at'),
    declinedAt: ts('declined_at'),
    declineReason: text('decline_reason'),
    lastReminderAt: ts('last_reminder_at'),
    /** BR-04-03: verification is refused until this instant after 5 wrong codes. */
    verificationLockedUntil: ts('verification_locked_until'),
    /** BR-04-03: wrong codes since the last success or lockout. */
    verificationFailures: integer('verification_failures').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index('recipients_envelope_idx').on(t.envelopeId, t.routingOrder),
    index('recipients_org_email_idx').on(t.organizationId, t.email),
    uniqueIndex('recipients_token_uq').on(t.accessTokenHash),
  ],
);

/**
 * FR-05-050..052: the columns a sender field adds, shared by `fields` and
 * `template_fields`. Placements with the same key are one value and carry the
 * same settings (BR-05-10).
 */
export function senderFieldColumns() {
  return {
    filledBy: fieldFiller('filled_by').notNull().default('signer'),
    /** Sender fields only: stable across label renames (FR-05-052). */
    key: text('key'),
    /** Lista */
    options: jsonb('options').$type<string[]>(),
    /** Canonical form, as `validateSenderValue` returns it. */
    defaultValue: text('default_value'),
    /** Número */
    minValue: doublePrecision('min_value'),
    maxValue: doublePrecision('max_value'),
    decimals: integer('decimals'),
    /** Texto */
    multiline: boolean('multiline').notNull().default(false),
  };
}

export const fields = pgTable(
  'fields',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    /** Null for sender fields (FR-05-050), which no recipient fills. */
    recipientId: uuid('recipient_id').references(() => recipients.id, { onDelete: 'cascade' }),
    type: fieldType('type').notNull(),
    ...senderFieldColumns(),
    /** 1-based page number. */
    page: integer('page').notNull(),
    /** Position and size in PDF points relative to the page (FR-03-025). */
    x: doublePrecision('x').notNull(),
    y: doublePrecision('y').notNull(),
    width: doublePrecision('width').notNull(),
    height: doublePrecision('height').notNull(),
    required: boolean('required').notNull().default(true),
    label: text('label'),
    placeholder: text('placeholder'),
    maxLength: integer('max_length'),
    /** FRD-09: how its text prints; null is the default style (BR-09-08). */
    style: jsonb('style').$type<FieldStyle>(),
    /** What the signer filled, or the sender's value for a sender field (FR-05-054). */
    value: text('value'),
    /**
     * Firma and Iniciales: the adopted_signatures row used (FRD-04 "Data touched").
     * Written only by the signing service, which checks it belongs to the same
     * recipient; no foreign key, to avoid a circular import with signing.ts.
     */
    adoptedSignatureId: uuid('adopted_signature_id'),
    filledAt: ts('filled_at'),
    ...timestamps,
  },
  (t) => [
    index('fields_envelope_idx').on(t.envelopeId),
    index('fields_document_idx').on(t.documentId, t.page),
    check(
      'fields_filler_ck',
      sql`(${t.filledBy} = 'signer' AND ${t.recipientId} IS NOT NULL) OR (${t.filledBy} = 'sender' AND ${t.recipientId} IS NULL AND ${t.key} IS NOT NULL)`,
    ),
  ],
);
