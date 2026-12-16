import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  documents,
  envelopes,
  fields,
  recipients,
  templateDocuments,
  templateFields,
  templateRoles,
  templates,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import type { Actor, StorageService } from '@signatrak/server/core';
import { FlatPreviewService } from './flat-preview.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const objects = new Map<string, Uint8Array>();
const puts: string[] = [];
const storage = {
  getObject: async (key: string) => objects.get(key) ?? null,
  putObject: async (key: string, bytes: Uint8Array) => {
    puts.push(key);
    objects.set(key, bytes);
  },
} as unknown as StorageService;
const service = new FlatPreviewService(db, storage);
let org: Tenant;
let other: Tenant;
let pdf: Uint8Array;

const actorOf = (tenant: Tenant): Actor =>
  ({
    kind: 'member',
    userId: tenant.owner.id,
    organizationId: tenant.organizationId,
    role: 'owner',
  }) as Actor;

beforeAll(async () => {
  org = await createTenant(db, 'Vista previa');
  other = await createTenant(db, 'Otra');
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  doc.addPage([612, 792]);
  pdf = await doc.save();
});
afterAll(() => handle.pool.end());

/** Text drawn into the content streams of a page (pdf-lib writes it as hex). */
async function textOn(bytes: Uint8Array, page: number): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const { PDFRawStream, decodePDFRawStream } = await import('pdf-lib');
  const contents = doc.getPages()[page - 1].node.Contents();
  const streams = contents && 'asArray' in contents ? contents.asArray() : [contents];
  let out = '';
  for (const ref of streams) {
    const stream = doc.context.lookup(ref as never);
    if (stream instanceof PDFRawStream) {
      out += Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
    }
  }
  const hex = [...out.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) =>
    Buffer.from(m[1], 'hex').toString('latin1'),
  );
  return hex.join(' | ');
}

async function draft(tenant: Tenant, status: 'draft' | 'sent' = 'draft') {
  const [envelope] = await db
    .insert(envelopes)
    .values({
      organizationId: tenant.organizationId,
      senderId: tenant.owner.id,
      title: 'Contrato',
      status,
    })
    .returning();
  const key = `${tenant.organizationId}/documents/${envelope.id}.pdf`;
  objects.set(key, pdf);
  const [doc] = await db
    .insert(documents)
    .values({
      organizationId: tenant.organizationId,
      envelopeId: envelope.id,
      name: 'contrato.pdf',
      order: 1,
      storageKey: key,
      pageCount: 2,
    })
    .returning();
  const [signer] = await db
    .insert(recipients)
    .values({
      organizationId: tenant.organizationId,
      envelopeId: envelope.id,
      type: 'signer',
      name: 'Ana Pérez',
      email: 'ana@correo.test',
    })
    .returning();
  const at = { organizationId: tenant.organizationId, envelopeId: envelope.id, documentId: doc.id };
  await db.insert(fields).values([
    {
      ...at,
      recipientId: signer.id,
      type: 'signature',
      page: 2,
      x: 400,
      y: 700,
      width: 165,
      height: 57,
    },
    {
      ...at,
      recipientId: signer.id,
      type: 'text',
      label: 'Cargo',
      page: 1,
      x: 60,
      y: 100,
      width: 165,
      height: 24,
    },
    { ...at, recipientId: signer.id, type: 'name', page: 2, x: 60, y: 700, width: 165, height: 24 },
  ]);
  return { envelope, doc };
}

describe('FlatPreviewService (FR-03-028, BR-03-14)', () => {
  it('AC-03-16: prints samples in outlined boxes, marks every page and stores nothing', async () => {
    const { envelope, doc } = await draft(org);
    puts.length = 0;
    const preview = await service.envelopeDocument(actorOf(org), envelope.id, doc.id);

    expect(preview.fileName).toBe('contrato (vista previa).pdf');
    const page1 = await textOn(preview.bytes, 1);
    const page2 = await textOn(preview.bytes, 2);
    expect(page1).toContain('Cargo');
    expect(page2).toContain('Ana Pérez');
    expect(page1).toContain('Vista previa: sin validez');
    expect(page2).toContain('Vista previa: sin validez');
    // The sample signature is an image on page 2.
    const out = await PDFDocument.load(preview.bytes);
    const xObjects = out
      .getPages()[1]
      .node.Resources()
      ?.get((await import('pdf-lib')).PDFName.of('XObject'));
    expect(xObjects).toBeDefined();
    expect(puts).toEqual([]);
  });

  it('BR-03-14: only before sending, and another organization gets not found (XR-03)', async () => {
    const sent = await draft(org, 'sent');
    await expect(
      service.envelopeDocument(actorOf(org), sent.envelope.id, sent.doc.id),
    ).rejects.toMatchObject({ status: 409 });
    const mine = await draft(org);
    await expect(
      service.envelopeDocument(actorOf(other), mine.envelope.id, mine.doc.id),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('templates: role names, Lista first option, and sender fields with a sample', async () => {
    const [template] = await db
      .insert(templates)
      .values({ organizationId: org.organizationId, ownerId: org.owner.id, name: 'Plantilla' })
      .returning();
    const key = `${org.organizationId}/templates/${template.id}.pdf`;
    objects.set(key, pdf);
    const [doc] = await db
      .insert(templateDocuments)
      .values({
        organizationId: org.organizationId,
        templateId: template.id,
        name: 'oferta.pdf',
        order: 1,
        storageKey: key,
      })
      .returning();
    const [role] = await db
      .insert(templateRoles)
      .values({
        organizationId: org.organizationId,
        templateId: template.id,
        key: 'empleado',
        name: 'Empleado',
        type: 'signer',
      })
      .returning();
    const at = { organizationId: org.organizationId, templateId: template.id, documentId: doc.id };
    await db.insert(templateFields).values([
      { ...at, roleId: role.id, type: 'name', page: 1, x: 60, y: 100, width: 165, height: 24 },
      {
        ...at,
        roleId: role.id,
        type: 'dropdown',
        label: 'Jornada',
        options: ['Tiempo completo', 'Medio tiempo'],
        page: 1,
        x: 60,
        y: 150,
        width: 165,
        height: 24,
      },
      {
        ...at,
        filledBy: 'sender',
        key: 'salario',
        type: 'number',
        decimals: 2,
        label: 'Salario',
        page: 1,
        x: 60,
        y: 200,
        width: 165,
        height: 24,
      },
    ]);
    const preview = await service.templateDocument(actorOf(org), template.id, doc.id);
    const page1 = await textOn(preview.bytes, 1);
    expect(page1).toContain('Empleado');
    expect(page1).toContain('Tiempo completo');
    expect(page1).toContain('1,234.00');
    await expect(
      service.templateDocument(actorOf(other), template.id, doc.id),
    ).rejects.toMatchObject({ status: 404 });
  });
});
