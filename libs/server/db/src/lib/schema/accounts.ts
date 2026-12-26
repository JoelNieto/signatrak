import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { id, timestamps, ts } from './columns';
import { memberRole } from './enums';

/** FR-01-051: one saved image, as made in the signature pad (FR-04-030). */
export interface SavedSignature {
  method: 'draw' | 'type' | 'upload';
  font: string | null;
  typedText: string | null;
  storageKey: string;
}

export interface SavedSignatures {
  signature?: SavedSignature;
  initials?: SavedSignature;
}

/**
 * FRD-01. Users are global; access to data is always through a membership.
 * Better Auth's user model (FRD-01 Decisions): the password lives in `accounts`,
 * the TOTP secret in `two_factors`.
 */
export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    /** `two-factor` plugin (FR-01-020). */
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    /** BR-01-05: wrong passwords in the current 15-minute window, and the lock they caused. */
    failedSignIns: integer('failed_sign_ins').notNull().default(0),
    failedSignInsSince: ts('failed_sign_ins_since'),
    lockedUntil: ts('locked_until'),
    /** FR-01-040: the organization a new session opens in. */
    lastOrganizationId: uuid('last_organization_id'),
    /** FR-01-051: the member's saved signature and initials; the PNGs live in object storage. */
    savedSignature: jsonb('saved_signature').$type<SavedSignatures>(),
    /** FR-07-052: member emails turned off; missing keys count as on. */
    notificationPreferences: jsonb('notification_preferences')
      .$type<Record<string, boolean>>()
      .notNull()
      .default({}),
    ...timestamps,
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
);

/** FRD-01 (Better Auth): how a user signs in. `credential` holds the scrypt hash (BR-01-02). */
export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    password: text('password'),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: ts('access_token_expires_at'),
    refreshTokenExpiresAt: ts('refresh_token_expires_at'),
    scope: text('scope'),
    ...timestamps,
  },
  (t) => [
    index('accounts_user_idx').on(t.userId),
    uniqueIndex('accounts_provider_uq').on(t.providerId, t.accountId),
  ],
);

/** FR-01-011 (Better Auth session model), plus the active organization (FR-01-040). */
export const memberSessions = pgTable(
  'member_sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    expiresAt: ts('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    activeOrganizationId: uuid('active_organization_id'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('member_sessions_token_uq').on(t.token),
    index('member_sessions_user_idx').on(t.userId),
  ],
);

/** Better Auth: email codes and reset tokens (BR-01-08). */
export const verifications = pgTable(
  'verifications',
  {
    id: id(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: ts('expires_at').notNull(),
    ...timestamps,
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
);

/** `two-factor` plugin (FR-01-020): secret and backup codes, both encrypted (BR-01-09). */
export const twoFactors = pgTable(
  'two_factors',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    secret: text('secret').notNull(),
    backupCodes: text('backup_codes').notNull(),
    verified: boolean('verified').notNull().default(true),
    failedVerificationCount: integer('failed_verification_count').notNull().default(0),
    lockedUntil: ts('locked_until'),
  },
  (t) => [index('two_factors_user_idx').on(t.userId)],
);

/** BR-01-05: Better Auth's rate limiter, shared by every API instance. */
export const authRateLimits = pgTable('auth_rate_limits', {
  id: id(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
});

/** FRD-01 "Events and audit": account security events, append-only, kept 1 year. */
export const securityEvents = pgTable(
  'security_events',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    payload: jsonb('payload').notNull().default({}),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
  },
  (t) => [index('security_events_user_idx').on(t.userId, t.occurredAt)],
);

/** FRD-02. The tenant (XR-03). */
export const organizations = pgTable('organizations', {
  id: id(),
  name: text('name').notNull(),
  logoStorageKey: text('logo_storage_key'),
  brandColour: text('brand_colour'),
  /** Org settings such as default expiry days (FR-03-031). */
  settings: jsonb('settings').notNull().default({}),
  ...timestamps,
});

/** FRD-02. One row per user per organization. */
export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: memberRole('role').notNull().default('member'),
    /** FRD-02 "Data model": who invited them; null for the founding Owner. */
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('memberships_org_user_uq').on(t.organizationId, t.userId),
    index('memberships_user_idx').on(t.userId),
    // BR-02-01: exactly one Owner per organization.
    uniqueIndex('memberships_one_owner_uq')
      .on(t.organizationId)
      .where(sql`${t.role} = 'owner'`),
  ],
);

/**
 * FRD-02: an invitation to join an organization (FR-02-001..006). Only the
 * hash of the link's token is stored (BR-02-04).
 */
export const invitations = pgTable(
  'invitations',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: memberRole('role').notNull(),
    tokenHash: text('token_hash').notNull(),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: ts('expires_at').notNull(),
    acceptedAt: ts('accepted_at'),
    revokedAt: ts('revoked_at'),
    /** BR-02-05 */
    resendCount: integer('resend_count').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('invitations_token_hash_uq').on(t.tokenHash),
    index('invitations_org_idx').on(t.organizationId, t.createdAt),
    // FR-02-005: one pending invitation per organization and address.
    uniqueIndex('invitations_pending_uq')
      .on(t.organizationId, t.email)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
  ],
);
