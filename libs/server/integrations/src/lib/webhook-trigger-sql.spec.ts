import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEBHOOK_EVENT_FOR_AUDIT } from '@signatrak/shared/domain';

const migration = readFileSync(
  join(import.meta.dirname, '../../../db/migrations/0013_webhooks.sql'),
  'utf8',
);

describe('webhook trigger (FRD-08 "Events")', () => {
  it('maps exactly the audit events in WEBHOOK_EVENT_FOR_AUDIT', () => {
    const body = migration.slice(migration.indexOf('CREATE FUNCTION "audit_events_webhooks"'));
    const pairs = [...body.matchAll(/WHEN '([a-z_.]+)' THEN '([a-z_.]+)'/g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(Object.fromEntries(pairs)).toEqual(WEBHOOK_EVENT_FOR_AUDIT);
  });
});
