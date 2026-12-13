import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import type { Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import { uploadKey, type Actor, type StorageService } from '@signatrak/server/core';
import { DocumentsService } from './documents.service';
import { EnvelopesService } from './envelopes.service';

const handle = connectTestDatabase();
const db: Database = handle.db;

/** In-memory object storage. */
const objects = new Map<string, Uint8Array>();
const storage = {
  getObject: async (key: string) => objects.get(key) ?? null,
  putObject: async (key: string, bytes: Uint8Array) => void objects.set(key, bytes),
  exists: async (key: string) => objects.has(key),
  deleteObjects: async (keys: readonly string[]) => keys.forEach((k) => objects.delete(k)),
  presignDownload: async (key: string) => `https://storage.test/${key}?signed`,
} as unknown as StorageService;

const envelopesService = new EnvelopesService(db);
const service = new DocumentsService(db, storage, envelopesService);

let org: Tenant;
let otherOrg: Tenant;
const member = (): Actor => ({
  kind: 'member',
  userId: org.member.id,
  organizationId: org.organizationId,
  role: 'member',
});
const outsider = (): Actor => ({
  kind: 'member',
  userId: otherOrg.owner.id,
  organizationId: otherOrg.organizationId,
  role: 'owner',
});

beforeAll(async () => {
  org = await createTenant(db, 'Acme');
  otherOrg = await createTenant(db, 'Otra');
});
afterAll(() => handle.pool.end());

async function upload(bytes: Uint8Array, organizationId = org.organizationId): Promise<string> {
  const id = randomUUID();
  objects.set(uploadKey(organizationId, id), bytes);
  return id;
}

async function pdf(pages = 3): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]);
  return doc.save();
}

describe('register (FR-03-001..007)', () => {
  it('AC-03-01: stores a 3-page PDF with its hash and names the envelope after it', async () => {
    const draft = await envelopesService.createDraft(member(), {});
    expect(draft.title).toBe('Sobre sin título');
    const uploadId = await upload(await pdf(3));

    const { document, warnings } = await service.register(member(), draft.id, {
      uploadId,
      name: 'Contrato de arrendamiento.pdf',
    });
    expect(warnings).toEqual([]);
    expect(document).toMatchObject({
      pageCount: 3,
      order: 1,
      name: 'Contrato de arrendamiento.pdf',
    });
    expect(document.originalHash).toMatch(/^[0-9a-f]{64}$/);
    expect(document.contentHash).toBe(document.originalHash);
    expect(objects.has(document.storageKey)).toBe(true);
    expect(objects.has(uploadKey(org.organizationId, uploadId))).toBe(false);
    expect((await envelopesService.get(member(), draft.id)).title).toBe(
      'Contrato de arrendamiento',
    );

    // A second document keeps the title and goes after the first.
    const second = await service.register(member(), draft.id, {
      uploadId: await upload(await pdf(1)),
      name: 'Anexo.pdf',
    });
    expect(second.document.order).toBe(2);
    expect((await envelopesService.get(member(), draft.id)).title).toBe(
      'Contrato de arrendamiento',
    );
  });

  it('BR-03-02: refuses files that are not PDFs, whatever their name', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Tipo' });
    const uploadId = await upload(new TextEncoder().encode('PK\u0003\u0004 no soy PDF'));
    await expect(
      service.register(member(), draft.id, { uploadId, name: 'falso.pdf' }),
    ).rejects.toMatchObject({
      reason: 'upload.invalidType',
    });
  });

  it('XR-03: an upload from another organization cannot be registered', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Ajeno' });
    const foreign = await upload(await pdf(1), otherOrg.organizationId);
    await expect(
      service.register(member(), draft.id, { uploadId: foreign, name: 'x.pdf' }),
    ).rejects.toMatchObject({
      reason: 'uploadNotFound',
    });
    await expect(
      service.register(outsider(), draft.id, {
        uploadId: await upload(await pdf(1), otherOrg.organizationId),
        name: 'x.pdf',
      }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('BR-03-01: at most 10 documents per envelope', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Diez' });
    const one = await pdf(1);
    for (let i = 0; i < 10; i++) {
      await service.register(member(), draft.id, {
        uploadId: await upload(one),
        name: `d${i}.pdf`,
      });
    }
    await expect(
      service.register(member(), draft.id, { uploadId: await upload(one), name: 'once.pdf' }),
    ).rejects.toMatchObject({
      reason: 'tooManyDocuments',
    });
  });
});

describe('pageImageUrl (FR-03-003)', () => {
  it('renders once, caches, and hides other tenants', async () => {
    const draft = await envelopesService.createDraft(member(), {});
    const { document } = await service.register(member(), draft.id, {
      uploadId: await upload(await pdf(2)),
      name: 'p.pdf',
    });

    const url = await service.pageImageUrl(member(), document.id, 2);
    expect(url).toBe(
      `https://storage.test/${org.organizationId}/pages/${document.id}/2.png?signed`,
    );
    const png = objects.get(`${org.organizationId}/pages/${document.id}/2.png`);
    expect([...(png?.subarray(0, 4) ?? [])]).toEqual([0x89, 0x50, 0x4e, 0x47]);

    await expect(service.pageImageUrl(member(), document.id, 3)).rejects.toMatchObject({
      status: 404,
    });
    await expect(service.pageImageUrl(outsider(), document.id, 1)).rejects.toMatchObject({
      status: 404,
    });
  });
});
