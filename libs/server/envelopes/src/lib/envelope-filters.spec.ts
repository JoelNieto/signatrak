import { describe, expect, it } from 'vitest';
import { and } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { filterConditions, visibleTo } from './envelope-filters';
import type { Actor } from '@signatrak/server/core';

const dialect = new PgDialect();
const render = (...conds: Parameters<typeof and>) => {
  const where = and(...conds);
  if (!where) throw new Error('no conditions');
  return dialect.sqlToQuery(where);
};

const OTHER = '00000000-0000-4000-8000-000000000102';
const member: Actor = {
  kind: 'member',
  userId: '00000000-0000-4000-8000-000000000101',
  organizationId: 'org-x',
  role: 'member',
};
const admin: Actor = { ...member, role: 'admin' };

describe('visibleTo', () => {
  it('always scopes by organization (XR-03)', () => {
    for (const actor of [member, admin]) {
      const q = render(visibleTo(actor));
      expect(q.sql).toContain('"envelopes"."organization_id" = $1');
      expect(q.params[0]).toBe('org-x');
    }
  });

  it('AC-03-13: members only see envelopes they sent or receive; admins see all', () => {
    expect(render(visibleTo(member)).sql).toContain('"envelopes"."sender_id"');
    expect(render(visibleTo(admin)).sql).not.toContain('"envelopes"."sender_id"');
  });
});

describe('filterConditions', () => {
  it('escapes LIKE wildcards in search', () => {
    const q = render(...filterConditions(admin, { search: '50%_off' }));
    expect(q.params).toContain('%50\\%\\_off%');
  });

  it('ignores the sender filter for non-admins (FR-03-062)', () => {
    const forMember = render(...filterConditions(member, { senderId: OTHER }));
    expect(forMember.params).not.toContain(OTHER);
    const forAdmin = render(...filterConditions(admin, { senderId: OTHER }));
    expect(forAdmin.params).toContain(OTHER);
  });
});
