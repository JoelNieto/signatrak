import { index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps, ts } from './columns';
import { organizations } from './accounts';
import { envelopes, recipients } from './envelopes';
import { signatureKind, signatureMethod, signerSessionMethod, verificationMethod } from './enums';

/*
 * FRD-04 "Data touched". Like every tenant table these carry organization_id
 * (XR-03) and envelope_id, so the signing service scopes each query to the
 * recipient's envelope without joins.
 */

/** BR-04-01, BR-04-04: one-time codes, stored only as hashes. */
export const verificationCodes = pgTable(
  'verification_codes',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => recipients.id, { onDelete: 'cascade' }),
    channel: verificationMethod('channel').notNull(),
    /** HMAC-SHA-256 of the code; the code itself is never stored or logged. */
    codeHash: text('code_hash').notNull(),
    expiresAt: ts('expires_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumedAt: ts('consumed_at'),
    /** Set when a newer code replaces this one (BR-04-01). */
    supersededAt: ts('superseded_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('verification_codes_recipient_idx').on(t.recipientId, t.createdAt)],
);

/** FR-04-011: a verified signer, tied to the recipient and the link version. */
export const signerSessions = pgTable(
  'signer_sessions',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => recipients.id, { onDelete: 'cascade' }),
    tokenVersion: integer('token_version').notNull(),
    method: signerSessionMethod('method').notNull().default('code'),
    /** Where the code went; null for a member's login and for sessions from before this column. */
    channel: verificationMethod('channel'),
    /** SHA-256 of the session cookie's secret; the secret itself is never stored. */
    secretHash: text('secret_hash').notNull(),
    verifiedAt: ts('verified_at').notNull().defaultNow(),
    lastActivityAt: ts('last_activity_at').notNull().defaultNow(),
    endedAt: ts('ended_at'),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [
    uniqueIndex('signer_sessions_secret_uq').on(t.secretHash),
    index('signer_sessions_recipient_idx').on(t.recipientId),
  ],
);

/** FR-04-020: consent to sign electronically, once per recipient per envelope. */
export const consents = pgTable(
  'consents',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => recipients.id, { onDelete: 'cascade' }),
    textVersion: text('text_version').notNull(),
    acceptedAt: ts('accepted_at').notNull().defaultNow(),
    ip: text('ip'),
    userAgent: text('user_agent'),
  },
  (t) => [uniqueIndex('consents_recipient_uq').on(t.recipientId)],
);

/** FR-04-030, FR-04-031: a signature or initials adopted once and reused. */
export const adoptedSignatures = pgTable(
  'adopted_signatures',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id, { onDelete: 'cascade' }),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => recipients.id, { onDelete: 'cascade' }),
    kind: signatureKind('kind').notNull(),
    method: signatureMethod('method').notNull(),
    /** Typed signatures: which of the three fonts. */
    font: text('font'),
    /** Typed signatures: the text as typed. */
    typedText: text('typed_text'),
    /** PNG stored with the envelope (BR-04-08). */
    storageKey: text('storage_key').notNull(),
    ...timestamps,
  },
  (t) => [index('adopted_signatures_recipient_idx').on(t.recipientId, t.kind)],
);

/**
 * The signature and initials remembered for a signer without an account, by the
 * email they verified (extends FR-04-033). Global like `users`: it belongs to
 * the person and is only ever returned to them, never to an organization.
 */
export const rememberedSignatures = pgTable(
  'remembered_signatures',
  {
    id: id(),
    /** Normalized (lower case). */
    email: text('email').notNull(),
    /** Who made it: it is offered only to a signer of that name. Empty matches nobody. */
    signerName: text('signer_name').notNull().default(''),
    kind: signatureKind('kind').notNull(),
    method: signatureMethod('method').notNull(),
    font: text('font'),
    typedText: text('typed_text'),
    storageKey: text('storage_key').notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex('remembered_signatures_email_kind_uq').on(t.email, t.kind)],
);
