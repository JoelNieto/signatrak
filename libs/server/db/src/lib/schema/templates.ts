import { boolean, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps } from './columns';
import { organizations, users } from './accounts';

/**
 * FRD-05 (not yet specified in detail). Documents, roles and fields are kept
 * as JSON until the template FRD fixes their shape.
 */
export const templates = pgTable('templates', {
  id: id(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id),
  name: text('name').notNull(),
  documents: jsonb('documents').notNull().default([]),
  roles: jsonb('roles').notNull().default([]),
  fields: jsonb('fields').notNull().default([]),
  defaultSubject: text('default_subject'),
  defaultMessage: text('default_message'),
  shared: boolean('shared').notNull().default(false),
  ...timestamps,
});
