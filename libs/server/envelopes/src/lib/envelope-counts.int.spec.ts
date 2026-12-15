import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { envelopes, recipients, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import type { Actor } from '@signatrak/server/core';
import type { EnvelopeStatus } from '@signatrak/shared/domain';
import { EnvelopesService } from './envelopes.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const service = new EnvelopesService(db);

let org: Tenant;
let otherOrg: Tenant;
const actorOf = (t: Tenant, who: 'owner' | 'member' | 'otherMember'): Actor => ({
  kind: 'member',
  userId: t[who].id,
  organizationId: t.organizationId,
  role: who === 'owner' ? 'owner' : 'member',
});

/** An envelope the member sent, moved to a status, with an optional signer. */
async function envelopeIn(status: EnvelopeStatus, signerEmail?: string) {
  const draft = await service.createDraft(actorOf(org, 'member'), { title: status });
  await db.update(envelopes).set({ status }).where(eq(envelopes.id, draft.id));
  if (signerEmail) {
    await db.insert(recipients).values({
      organizationId: org.organizationId,
      envelopeId: draft.id,
      type: 'signer',
      name: 'Firmante',
      email: signerEmail,
      status: 'sent',
    });
  }
}

beforeAll(async () => {
  org = await createTenant(db, 'Counts');
  otherOrg = await createTenant(db, 'Counts other');
  await envelopeIn('draft');
  await envelopeIn('sent', org.otherMember.email);
  await envelopeIn('viewed');
  await envelopeIn('completed');
  await envelopeIn('declined');
  await envelopeIn('expired');
});
afterAll(() => handle.pool.end());

describe('EnvelopesService.counts (FR-03-061 views in the sidebar)', () => {
  it('counts each view with the quick-filter rules, for the sender', async () => {
    expect(await service.counts(actorOf(org, 'member'))).toEqual({
      all: 6,
      needsMySignature: 0,
      waitingForOthers: 2,
      completed: 1,
      drafts: 1,
      expiredOrDeclined: 2,
    });
  });

  it('FR-03-063: a member who is a signer sees only what they may see', async () => {
    expect(await service.counts(actorOf(org, 'otherMember'))).toEqual({
      all: 1,
      needsMySignature: 1,
      waitingForOthers: 0,
      completed: 0,
      drafts: 0,
      expiredOrDeclined: 0,
    });
  });

  it('XR-03: another organization counts none of them', async () => {
    const counts = await service.counts(actorOf(otherOrg, 'owner'));
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
  });
});
