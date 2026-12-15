import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  auditEvents,
  completedArtifacts,
  envelopes,
  recipients,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import { AuditService } from '@signatrak/server/audit';
import { formatSigningDate } from '@signatrak/shared/domain';
import { links, memoryStorage, sentEnvelope, type SentEnvelope } from '../testing/fixtures';
import { SignerAccess } from './signer-access';
import { SignerCopyService } from './signer-copy.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const { storage } = memoryStorage();
const access = new SignerAccess(db, links);
const copies = new SignerCopyService(db, access, new AuditService(db), storage);

const DAY = 86_400_000;
let codes = 0;
/** BR-06-04: codes are unique; 12 Crockford characters. */
const nextCode = () => `ABCDEFGH${String(++codes).padStart(4, '0')}`;
let org: Tenant;
beforeAll(async () => {
  org = await createTenant(db, 'Acme');
});
afterAll(() => handle.pool.end());

/** Both signers signed and the envelope is Completado; sealed when `sealedAt` is given. */
async function completed(sealedAt?: Date): Promise<SentEnvelope> {
  const e = await sentEnvelope(db, org, [{ name: 'Ana' }, { name: 'Beto' }]);
  // Ana signs first: same routing order, so the copy lists signers by when they signed.
  for (const [name, signedAt] of [
    ['Ana', new Date('2026-12-14T15:00:00Z')],
    ['Beto', new Date('2026-12-14T16:00:00Z')],
  ] as const) {
    const signer = e.signers.find((s) => s.name === name);
    if (!signer) throw new Error(`No signer ${name}`);
    await db
      .update(recipients)
      .set({ status: 'signed', signedAt })
      .where(eq(recipients.id, signer.id));
  }
  await db.update(envelopes).set({ status: 'completed' }).where(eq(envelopes.id, e.envelope.id));
  if (sealedAt) {
    await db.insert(completedArtifacts).values({
      organizationId: org.organizationId,
      envelopeId: e.envelope.id,
      sealedPdfStorageKey: `${org.organizationId}/sealed/${e.envelope.id}.pdf`,
      certificateStorageKey: `${org.organizationId}/sealed/${e.envelope.id}-cert.pdf`,
      finalHash: 'f'.repeat(64),
      certificateHash: 'c'.repeat(64),
      verificationCode: nextCode(),
      sealCertificateFingerprint: 'a'.repeat(64),
      sealedAt,
    });
  }
  return e;
}

describe('SignerCopyService (FR-07-031)', () => {
  it('FR-07-031: opens the sealed copy without a code, with who signed and when', async () => {
    const sealedAt = new Date();
    const e = await completed(sealedAt);
    const copy = await copies.copy({ token: e.tokens['Ana'] });
    expect(copy).toMatchObject({
      state: 'ready',
      envelopeTitle: e.envelope.title,
      organizationName: expect.stringMatching(/^Acme/),
      sealedOn: formatSigningDate(sealedAt),
      verificationCode: expect.stringMatching(/^ABCD-EFGH-\d{4}$/),
      signers: [
        { name: 'Ana', signedOn: '14/12/2026' },
        { name: 'Beto', signedOn: '14/12/2026' },
      ],
    });
    expect(copy.state === 'ready' && copy.documents).toHaveLength(1);
  });

  it('FR-07-031: says sealing is still running before FRD-06 finishes', async () => {
    const e = await completed();
    expect(await copies.copy({ token: e.tokens['Ana'] })).toEqual({ state: 'sealing' });
    await expect(copies.downloadUrl({ token: e.tokens['Ana'] }, 'documents')).rejects.toMatchObject(
      { reason: 'notSealed' },
    );
  });

  it('FR-07-031: closes 30 days after sealing; the code path stays (FR-06-051)', async () => {
    const sealedAt = new Date(Date.now() - 31 * DAY);
    const e = await completed(sealedAt);
    expect(await copies.copy({ token: e.tokens['Ana'] })).toMatchObject({ state: 'closed' });
    await expect(
      copies.downloadUrl({ token: e.tokens['Ana'] }, 'certificate'),
    ).rejects.toMatchObject({ reason: 'copyLinkClosed' });
  });

  it('FR-06-050: each download is audited with its part', async () => {
    const e = await completed(new Date());
    const request = { token: e.tokens['Beto'], ip: '190.0.0.9' };
    expect(await copies.downloadUrl(request, 'documents')).toContain('(firmado).pdf');
    expect(await copies.downloadUrl(request, 'certificate')).toContain('(certificado).pdf');
    const events = await db
      .select()
      .from(auditEvents)
      .where(
        and(eq(auditEvents.envelopeId, e.envelope.id), eq(auditEvents.type, 'document.downloaded')),
      );
    expect(events.map((x) => (x.payload as { part: string }).part)).toEqual([
      'documents',
      'certificate',
    ]);
    expect(events[0].ip).toBe('190.0.0.9');
  });

  it('FR-04-003: before completion the link fails as the signing link would', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Carla' }]);
    await expect(copies.copy({ token: e.tokens['Carla'] })).rejects.toMatchObject({
      reason: 'link.invalid',
    });
  });

  it('XR-03: a forged token looks like an unknown link', async () => {
    await expect(copies.copy({ token: 'x.1.forged' })).rejects.toMatchObject({
      reason: 'link.invalid',
    });
  });
});
