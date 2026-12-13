import { boolean, index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps, ts } from './columns';
import { memberRole } from './enums';

/** FRD-01. Users are global; access to data is always through a membership. */
export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash'),
    emailVerifiedAt: ts('email_verified_at'),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    mfaSecretEncrypted: text('mfa_secret_encrypted'),
    /** Saved signature: { method, image | text + font } as adopted in the SigningPad. */
    savedSignature: jsonb('saved_signature'),
    ...timestamps,
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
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
    ...timestamps,
  },
  (t) => [
    uniqueIndex('memberships_org_user_uq').on(t.organizationId, t.userId),
    index('memberships_user_idx').on(t.userId),
  ],
);
