import { describe, expect, it } from 'vitest';
import { getTableColumns, is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import * as schema from './index';

const tables = Object.values(schema).filter((v): v is PgTable => is(v, PgTable));
/** Global tables: users exist across organizations; organizations are the tenant itself. */
const GLOBAL = new Set(['users', 'organizations']);

describe('schema', () => {
  it('defines every FRD-00, FRD-04 and FRD-06 entity', () => {
    expect(tables.map((t) => getTableConfig(t).name).sort()).toEqual([
      'adopted_signatures',
      'api_keys',
      'audit_events',
      'completed_artifacts',
      'consents',
      'documents',
      'envelopes',
      'fields',
      'idempotency_keys',
      'memberships',
      'organizations',
      'recipients',
      'sealing_jobs',
      'signer_sessions',
      'templates',
      'users',
      'verification_codes',
      'webhook_subscriptions',
    ]);
  });

  it.each(
    tables
      .filter((t) => !GLOBAL.has(getTableConfig(t).name))
      .map((t) => [getTableConfig(t).name, t]),
  )('XR-03: %s carries a non-null organization_id', (_, table) => {
    const column = getTableColumns(table as PgTable)['organizationId'];
    expect(column).toBeDefined();
    expect(column.notNull).toBe(true);
  });
});
