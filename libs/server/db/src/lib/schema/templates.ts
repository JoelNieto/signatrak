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
import type { FieldStyle } from '@signatrak/shared/domain';
import { id, timestamps, ts } from './columns';
import { organizations, users } from './accounts';
import { fieldType, recipientType, verificationMethod } from './enums';
import { senderFieldColumns, type PageSize } from './envelopes';

/**
 * FRD-05: a reusable envelope with roles in place of people. Documents, roles
 * and fields live in child tables shaped like the envelope ones, so the editor
 * and copy-on-use (FR-05-031) work on the same shapes. Settings left null take
 * the organization's default when the template is used (BR-05-06).
 */
export const templates = pgTable(
  'templates',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    description: text('description'),
    /** BR-05-01: false = only the owner sees it; true = the whole organization. */
    shared: boolean('shared').notNull().default(false),
    defaultSubject: text('default_subject'),
    defaultMessage: text('default_message'),
    expiryDays: integer('expiry_days'),
    reminderEnabled: boolean('reminder_enabled'),
    reminderIntervalDays: integer('reminder_interval_days'),
    routingEnabled: boolean('routing_enabled').notNull().default(false),
    /** FR-05-040 */
    timesUsed: integer('times_used').notNull().default(0),
    ...timestamps,
  },
  (t) => [index('templates_org_owner_idx').on(t.organizationId, t.ownerId)],
);

export const templateDocuments = pgTable(
  'template_documents',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    templateId: uuid('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    order: integer('order').notNull(),
    storageKey: text('storage_key').notNull(),
    sizeBytes: integer('size_bytes'),
    pageCount: integer('page_count'),
    pages: jsonb('pages').$type<PageSize[]>(),
    /** SHA-256 hex of the uploaded original (BR-05-05, FR-03-003). */
    originalHash: text('original_hash'),
    /** SHA-256 hex of the stored file (forms flattened, FR-03-005). */
    contentHash: text('content_hash'),
    hasExistingSignatures: boolean('has_existing_signatures').notNull().default(false),
    ...timestamps,
  },
  (t) => [index('template_documents_template_idx').on(t.templateId, t.order)],
);

/** FR-05-010..012: a placeholder recipient. */
export const templateRoles = pgTable(
  'template_roles',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    templateId: uuid('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'cascade' }),
    /** BR-05-08: stable across renames; FRD-08 fills roles by it. */
    key: text('key').notNull(),
    name: text('name').notNull(),
    type: recipientType('type').notNull(),
    routingOrder: integer('routing_order').notNull().default(1),
    verificationMethod: verificationMethod('verification_method').notNull().default('email'),
    /** FR-05-011: a person who always plays this role. */
    fixedName: text('fixed_name'),
    fixedEmail: text('fixed_email'),
    fixedPhone: text('fixed_phone'),
    colour: text('colour'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('template_roles_key_uq').on(t.templateId, t.key),
    index('template_roles_template_idx').on(t.templateId, t.routingOrder),
  ],
);

/**
 * FR-05-020: fields assigned to roles, and sender fields with no role
 * (FR-05-050); same geometry as `fields` (FR-03-025).
 */
export const templateFields = pgTable(
  'template_fields',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    templateId: uuid('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'cascade' }),
    documentId: uuid('document_id')
      .notNull()
      .references(() => templateDocuments.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id').references(() => templateRoles.id, { onDelete: 'cascade' }),
    type: fieldType('type').notNull(),
    ...senderFieldColumns(),
    page: integer('page').notNull(),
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
    ...timestamps,
  },
  (t) => [
    index('template_fields_template_idx').on(t.templateId),
    check(
      'template_fields_filler_ck',
      sql`(${t.filledBy} = 'signer' AND ${t.roleId} IS NOT NULL) OR (${t.filledBy} = 'sender' AND ${t.roleId} IS NULL AND ${t.key} IS NOT NULL)`,
    ),
  ],
);

/**
 * XR-05 for templates: append-only, not hash-chained. The envelope's own trail
 * records which template it came from (FRD-05 Decisions).
 */
export const templateEvents = pgTable(
  'template_events',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    /** Kept after the template is deleted, so its history survives. */
    templateId: uuid('template_id').notNull(),
    type: text('type').notNull(),
    /** { kind: 'member' | 'api', userId | apiKeyId } */
    actor: jsonb('actor').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    payload: jsonb('payload').notNull().default({}),
  },
  (t) => [index('template_events_template_idx').on(t.templateId, t.occurredAt)],
);
