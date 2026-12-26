import { describe, expect, it } from 'vitest';
import { getTableColumns, is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import * as schema from './index';

const tables = Object.values(schema).filter((v): v is PgTable => is(v, PgTable));
/**
 * Global tables: users exist across organizations; organizations are the tenant
 * itself; a bounced address is suppressed for every organization (BR-07-05); a
 * remembered signature belongs to the signer, not to who sent the envelope.
 */
const GLOBAL = new Set(['users', 'organizations', 'email_suppressions', 'remembered_signatures']);
/** FRD-01: a user's own sign-in records, which belong to the user rather than to an organization. */
const USER_SCOPED = new Set([
  'accounts',
  'member_sessions',
  'two_factors',
  'security_events',
  'verifications',
  'auth_rate_limits',
]);

describe('schema', () => {
  it('defines every FRD-00, FRD-01, FRD-02, FRD-04, FRD-05, FRD-06, FRD-07 and FRD-08 entity', () => {
    expect(tables.map((t) => getTableConfig(t).name).sort()).toEqual([
      'accounts',
      'adopted_signatures',
      'api_keys',
      'audit_events',
      'auth_rate_limits',
      'completed_artifacts',
      'consents',
      'documents',
      'email_suppressions',
      'envelopes',
      'fields',
      'idempotency_keys',
      'in_app_notifications',
      'integration_events',
      'invitations',
      'member_sessions',
      'memberships',
      'notifications',
      'organizations',
      'rate_limit_buckets',
      'recipients',
      'remembered_signatures',
      'sealing_jobs',
      'security_events',
      'signer_sessions',
      'template_documents',
      'template_events',
      'template_fields',
      'template_roles',
      'templates',
      'two_factors',
      'users',
      'verification_codes',
      'verifications',
      'webhook_deliveries',
      'webhook_subscriptions',
    ]);
  });

  it.each(
    tables
      .filter(
        (t) => !GLOBAL.has(getTableConfig(t).name) && !USER_SCOPED.has(getTableConfig(t).name),
      )
      .map((t) => [getTableConfig(t).name, t]),
  )('XR-03: %s carries a non-null organization_id', (_, table) => {
    const column = getTableColumns(table as PgTable)['organizationId'];
    expect(column).toBeDefined();
    expect(column.notNull).toBe(true);
  });
});
