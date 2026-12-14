import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  completedArtifacts,
  envelopes,
  sealingJobs,
  type Database,
  type EnvelopeRow,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  certificateKey,
  sealedPdfKey,
  type Actor,
  type StorageService,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { SealedFilesService } from './sealed-files.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const audit = new AuditService(db);
const objects = new Map<string, Uint8Array>();
const storage = {
  exists: async (key: string) => objects.has(key),
  getObject: async (key: string) => objects.get(key) ?? null,
  putObject: async (key: string, bytes: Uint8Array) => void objects.set(key, bytes),
  presignDownload: async (key: string, name?: string) =>
    `https://s3.test/${key}?name=${encodeURIComponent(name ?? '')}`,
} as unknown as StorageService;
const files = new SealedFilesService(db, storage, audit);
let org: Tenant;

beforeAll(async () => {
  org = await createTenant(db, 'Archivos sellados');
});
afterAll(() => handle.pool.end());

function ownerOf(tenant: Tenant): Actor {
  return {
    kind: 'member',
    userId: tenant.owner.id,
    organizationId: tenant.organizationId,
    role: 'owner',
  } as Actor;
}

async function completedEnvelope(): Promise<EnvelopeRow> {
  const [envelope] = await db
    .insert(envelopes)
    .values({
      organizationId: org.organizationId,
      senderId: org.owner.id,
      title: 'Contrato de servicios',
      status: 'completed',
      sentAt: new Date(Date.now() - 3_600_000),
      completedAt: new Date(),
    })
    .returning();
  await db
    .insert(sealingJobs)
    .values({ organizationId: org.organizationId, envelopeId: envelope.id });
  return envelope;
}

/** What the sealing job leaves behind (FR-06-043), without running it. */
async function seal(envelope: EnvelopeRow): Promise<void> {
  const sealedKey = sealedPdfKey(org.organizationId, envelope.id);
  const certKey = certificateKey(org.organizationId, envelope.id);
  objects.set(sealedKey, new TextEncoder().encode('%PDF-sealed'));
  objects.set(certKey, new TextEncoder().encode('%PDF-certificate'));
  await db.insert(completedArtifacts).values({
    organizationId: org.organizationId,
    envelopeId: envelope.id,
    sealedPdfStorageKey: sealedKey,
    certificateStorageKey: certKey,
    finalHash: 'a'.repeat(64),
    certificateHash: 'b'.repeat(64),
    verificationCode: envelope.id.replace(/-/g, '').slice(0, 12).toUpperCase(),
    sealCertificateFingerprint: 'c'.repeat(64),
    sealedAt: new Date(),
  });
  await db
    .update(sealingJobs)
    .set({ status: 'done' })
    .where(eq(sealingJobs.envelopeId, envelope.id));
}

describe('sealed files (FR-06-042, FR-06-050)', () => {
  it('AC-06-12: refuses downloads while sealing and reports the state', async () => {
    const envelope = await completedEnvelope();
    expect(await files.state(envelope)).toMatchObject({ status: 'sealing' });
    await expect(files.downloadUrl(ownerOf(org), envelope.id, 'documents')).rejects.toMatchObject({
      reason: 'notSealed',
    });
  });

  it('FR-06-042: a job that gave up reports failed', async () => {
    const envelope = await completedEnvelope();
    await db
      .update(sealingJobs)
      .set({ status: 'failed' })
      .where(eq(sealingJobs.envelopeId, envelope.id));
    expect(await files.state(envelope)).toMatchObject({ status: 'failed' });
  });

  it('AC-06-11: once sealed, each part downloads and is audited with its part', async () => {
    const envelope = await completedEnvelope();
    await seal(envelope);
    const state = await files.state(envelope);
    expect(state.status).toBe('sealed');
    expect(state.verificationCode).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);

    const actor = ownerOf(org);
    expect(await files.downloadUrl(actor, envelope.id, 'documents')).toContain('sobre-sellado.pdf');
    expect(await files.downloadUrl(actor, envelope.id, 'certificate')).toContain('certificado.pdf');
    const zipUrl = await files.downloadUrl(actor, envelope.id, 'all', { ip: '190.0.0.1' });
    expect(zipUrl).toContain('.zip');
    expect(decodeURIComponent(zipUrl)).toContain(
      'Contrato de servicios (firmado y certificado).zip',
    );
    const downloads = (await audit.list(org.organizationId, envelope.id)).filter(
      (e) => e.type === 'document.downloaded',
    );
    expect(downloads.map((e) => (e.payload as { part: string }).part)).toEqual([
      'documents',
      'certificate',
      'all',
    ]);
    expect(downloads[2].ip).toBe('190.0.0.1');
  });

  it('AC-06-17 / XR-03: another organization gets not found', async () => {
    const envelope = await completedEnvelope();
    await seal(envelope);
    const other = await createTenant(db, 'Otra');
    await expect(files.downloadUrl(ownerOf(other), envelope.id, 'documents')).rejects.toMatchObject(
      { status: 404 },
    );
  });
});
