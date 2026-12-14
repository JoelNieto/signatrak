import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { and, eq } from 'drizzle-orm';
import {
  documents,
  fields,
  organizations,
  recipients,
  templateEvents,
  templates,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import { uploadKey, type Actor, type StorageService } from '@signatrak/server/core';
import { LIMITS } from '@signatrak/shared/domain';
import { DocumentsService } from '../documents.service';
import { EnvelopesService } from '../envelopes.service';
import { TemplatesService } from './templates.service';
import { TemplateUseService } from './template-use.service';

const handle = connectTestDatabase();
const db: Database = handle.db;

/** In-memory object storage. */
const objects = new Map<string, Uint8Array>();
const storage = {
  getObject: async (key: string) => objects.get(key) ?? null,
  putObject: async (key: string, bytes: Uint8Array) => void objects.set(key, bytes),
  exists: async (key: string) => objects.has(key),
  copyObject: async (from: string, to: string) => {
    const bytes = objects.get(from);
    if (!bytes) throw new Error(`missing ${from}`);
    objects.set(to, bytes);
  },
  deleteObjects: async (keys: readonly string[]) => keys.forEach((k) => objects.delete(k)),
  presignDownload: async (key: string) => `https://storage.test/${key}?signed`,
} as unknown as StorageService;

const NO_SMS = {};
const envelopesService = new EnvelopesService(db);
const documentsService = new DocumentsService(db, storage, envelopesService);
const service = new TemplatesService(db, storage, documentsService, NO_SMS);
const use = new TemplateUseService(db, storage, service, documentsService, NO_SMS);

let org: Tenant;
let otherOrg: Tenant;
const actor = (userId: string, role: 'owner' | 'admin' | 'member', o = org): Actor => ({
  kind: 'member',
  userId,
  organizationId: o.organizationId,
  role,
});
const ana = () => actor(org.member.id, 'member');
const beto = () => actor(org.otherMember.id, 'member');
const admin = () => actor(org.owner.id, 'owner');
const outsider = () => actor(otherOrg.owner.id, 'owner', otherOrg);

beforeAll(async () => {
  org = await createTenant(db, 'Inmobiliaria');
  otherOrg = await createTenant(db, 'Otra');
});
afterAll(() => handle.pool.end());

async function upload(pages = 2): Promise<string> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]);
  const id = randomUUID();
  objects.set(uploadKey(org.organizationId, id), await doc.save());
  return id;
}

/** "Contrato de arriendo": 1 PDF, roles Arrendatario, Arrendador and Copia, 6 fields. */
async function leaseTemplate(name = `Contrato de arriendo ${randomUUID().slice(0, 6)}`) {
  const template = await service.create(ana(), { name });
  const doc = await service.addDocument(ana(), template.id, {
    uploadId: await upload(2),
    name: 'Contrato.pdf',
  });
  const tenant = await service.addRole(ana(), template.id, {
    name: 'Arrendatario',
    type: 'signer',
  });
  const landlord = await service.addRole(ana(), template.id, {
    name: 'Arrendador',
    type: 'signer',
  });
  const copy = await service.addRole(ana(), template.id, { name: 'Copia', type: 'cc' });
  const place = (
    roleId: string,
    page: number,
    y: number,
    type: 'signature' | 'date_signed' | 'text',
  ) => ({
    documentId: doc.id,
    roleId,
    type,
    page,
    x: 72,
    y: y * 792,
    width: 180,
    height: 40,
    label: type === 'text' ? 'Cédula' : null,
  });
  await service.upsertFields(ana(), template.id, [
    place(tenant.id, 1, 0.1, 'signature'),
    place(tenant.id, 1, 0.2, 'date_signed'),
    place(tenant.id, 2, 0.3, 'text'),
    place(landlord.id, 1, 0.4, 'signature'),
    place(landlord.id, 1, 0.5, 'date_signed'),
    place(landlord.id, 2, 0.6, 'text'),
  ]);
  await service.update(ana(), template.id, {
    subject: 'Firma: {título}',
    message: 'Por favor revise y firme el contrato.',
  });
  return { template, doc, tenant, landlord, copy };
}

const people = [
  { key: 'arrendatario', name: 'Carlos Pérez', email: 'carlos@correo.pa' },
  { key: 'arrendador', name: 'Gerencia', email: 'gerente@inmobiliaria.pa' },
];

describe('using a template (FR-05-030..033, BR-05-03..06)', () => {
  it('AC-05-01: a draft with both recipients, 6 fields on the right people, subject and message', async () => {
    const { template, doc } = await leaseTemplate();
    const { envelope, droppedRoles } = await use.use(ana(), template.id, { fills: people });

    expect(envelope).toMatchObject({
      status: 'draft',
      title: template.name,
      subject: `Firma: ${template.name}`,
      message: 'Por favor revise y firme el contrato.',
      sourceTemplateId: template.id,
      sourceTemplateName: template.name,
      senderId: org.member.id,
    });
    expect(droppedRoles).toEqual([{ key: 'copia', name: 'Copia', fieldCount: 0 }]);

    const people2 = await db
      .select()
      .from(recipients)
      .where(eq(recipients.envelopeId, envelope.id));
    expect(people2.map((r) => [r.name, r.email, r.type]).sort()).toEqual([
      ['Carlos Pérez', 'carlos@correo.pa', 'signer'],
      ['Gerencia', 'gerente@inmobiliaria.pa', 'signer'],
    ]);
    const placed = await db.select().from(fields).where(eq(fields.envelopeId, envelope.id));
    expect(placed).toHaveLength(6);
    const carlos = people2.find((r) => r.email === 'carlos@correo.pa');
    expect(
      placed
        .filter((f) => f.recipientId === carlos?.id)
        .map((f) => f.type)
        .sort(),
    ).toEqual(['date_signed', 'signature', 'text']);

    // BR-05-04, BR-05-05: an own copy in storage with the same hash.
    const [copy] = await db.select().from(documents).where(eq(documents.envelopeId, envelope.id));
    expect(copy.storageKey).not.toBe(doc.storageKey);
    expect(objects.get(copy.storageKey)).toEqual(objects.get(doc.storageKey));
    expect(copy.originalHash).toBe(doc.originalHash);

    const [row] = await db.select().from(templates).where(eq(templates.id, template.id));
    expect(row.timesUsed).toBe(1);
    const used = await db
      .select()
      .from(templateEvents)
      .where(
        and(eq(templateEvents.templateId, template.id), eq(templateEvents.type, 'template.used')),
      );
    expect(used[0].payload).toMatchObject({ envelopeId: envelope.id });
  });

  it('AC-05-02: later template edits never reach the draft', async () => {
    const { template } = await leaseTemplate();
    const { envelope } = await use.use(ana(), template.id, { fills: people });
    await service.update(ana(), template.id, { message: 'Mensaje nuevo' });
    expect((await envelopesService.get(ana(), envelope.id)).message).toBe(
      'Por favor revise y firme el contrato.',
    );
  });

  it('AC-05-03: deleting the template keeps the envelope, its files and the template name', async () => {
    const { template, doc } = await leaseTemplate();
    const { envelope } = await use.use(ana(), template.id, { fills: people });
    await service.delete(ana(), template.id);

    expect(objects.has(doc.storageKey)).toBe(false);
    const after = await envelopesService.get(ana(), envelope.id);
    expect(after.sourceTemplateId).toBeNull();
    expect(after.sourceTemplateName).toBe(template.name);
    const [copy] = await db.select().from(documents).where(eq(documents.envelopeId, envelope.id));
    expect(objects.has(copy.storageKey)).toBe(true);
    const deleted = await db
      .select()
      .from(templateEvents)
      .where(eq(templateEvents.templateId, template.id));
    expect(deleted.map((e) => e.type)).toContain('template.deleted');
  });

  it('AC-05-07: a fixed person fills the role unless the sender changes it', async () => {
    const { template, landlord } = await leaseTemplate();
    await service.updateRole(ana(), landlord.id, {
      fixedName: 'Gerencia',
      fixedEmail: 'Gerente@Inmobiliaria.pa',
    });
    const fixed = await use.use(ana(), template.id, { fills: [people[0]] });
    const rows = await db
      .select()
      .from(recipients)
      .where(eq(recipients.envelopeId, fixed.envelope.id));
    expect(rows.map((r) => r.email).sort()).toEqual([
      'carlos@correo.pa',
      'gerente@inmobiliaria.pa',
    ]);

    const changed = await use.use(ana(), template.id, {
      fills: [
        people[0],
        { key: 'arrendador', name: 'Otra Gerente', email: 'otra@inmobiliaria.pa' },
      ],
    });
    const rows2 = await db
      .select()
      .from(recipients)
      .where(eq(recipients.envelopeId, changed.envelope.id));
    expect(rows2.map((r) => r.email)).toContain('otra@inmobiliaria.pa');
  });

  it('AC-05-08, FR-05-033: an empty role is left out with its fields; one signer is required', async () => {
    const { template } = await leaseTemplate();
    const { envelope, droppedRoles } = await use.use(ana(), template.id, {
      fills: [people[0], { key: 'arrendador', name: '', email: '' }],
    });
    expect(droppedRoles.map((r) => [r.key, r.fieldCount])).toEqual([
      ['arrendador', 3],
      ['copia', 0],
    ]);
    const placed = await db.select().from(fields).where(eq(fields.envelopeId, envelope.id));
    expect(placed).toHaveLength(3);

    await expect(use.use(ana(), template.id, { fills: [] })).rejects.toMatchObject({
      reason: 'templateNeedsSigner',
    });
  });

  it('AC-05-09: empty settings take the organization default at use time', async () => {
    const { template } = await leaseTemplate();
    await service.update(ana(), template.id, { expiryDays: null, reminderIntervalDays: 7 });
    await db
      .update(organizations)
      .set({ settings: { defaultExpiryDays: 45 } })
      .where(eq(organizations.id, org.organizationId));
    try {
      const { envelope } = await use.use(ana(), template.id, { fills: people });
      expect(envelope.expiryDays).toBe(45);
      expect(envelope.reminderIntervalDays).toBe(7);
    } finally {
      await db
        .update(organizations)
        .set({ settings: {} })
        .where(eq(organizations.id, org.organizationId));
    }
  });

  it('AC-05-12: a template without a signer role cannot be used', async () => {
    const template = await service.create(ana(), { name: `Sin firmante ${randomUUID()}` });
    await service.addDocument(ana(), template.id, { uploadId: await upload(1), name: 'a.pdf' });
    await service.addRole(ana(), template.id, { name: 'Copia', type: 'cc' });
    expect((await service.get(ana(), template.id)).gaps).toEqual(['noSignerRole']);
    await expect(
      use.use(ana(), template.id, { fills: [{ key: 'copia', name: 'X', email: 'x@y.pa' }] }),
    ).rejects.toMatchObject({ reason: 'templateIncomplete' });
  });

  it('BR-03-05 and unknown keys are refused, and nothing is left behind', async () => {
    const { template } = await leaseTemplate();
    const before = objects.size;
    await expect(
      use.use(ana(), template.id, {
        fills: [people[0], { key: 'arrendador', name: 'Otro', email: 'carlos@correo.pa' }],
      }),
    ).rejects.toMatchObject({ reason: 'duplicateSigner' });
    await expect(
      use.use(ana(), template.id, { fills: [{ key: 'fiador', name: 'X', email: 'x@y.pa' }] }),
    ).rejects.toMatchObject({ reason: 'unknownRole' });
    expect(objects.size).toBe(before);
  });

  it('XR-03: another organization cannot use the template', async () => {
    const { template } = await leaseTemplate();
    await expect(use.use(outsider(), template.id, { fills: people })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('saving an envelope as a template (FR-05-002)', () => {
  it('AC-05-10: 2 signers and 1 Copia become Firmante 1, Firmante 2, Copia 1 with the same fields', async () => {
    const { template } = await leaseTemplate();
    const { envelope } = await use.use(ana(), template.id, {
      fills: [...people, { key: 'copia', name: 'Archivo', email: 'archivo@inmobiliaria.pa' }],
    });
    const saved = await service.saveFromEnvelope(ana(), envelope.id, {
      name: `Desde sobre ${randomUUID().slice(0, 6)}`,
    });
    const detail = await service.get(ana(), saved.id);
    expect(detail.template).toMatchObject({
      shared: false,
      ownerId: org.member.id,
      defaultMessage: 'Por favor revise y firme el contrato.',
    });
    expect(detail.roles.map((r) => [r.name, r.key, r.type, r.fixedEmail]).sort()).toEqual([
      ['Copia 1', 'copia-1', 'cc', null],
      ['Firmante 1', 'firmante-1', 'signer', null],
      ['Firmante 2', 'firmante-2', 'signer', null],
    ]);
    expect(detail.fields).toHaveLength(6);
    expect(detail.documents[0].storageKey).not.toBe(
      (await db.select().from(documents).where(eq(documents.envelopeId, envelope.id)))[0]
        .storageKey,
    );
    expect(detail.gaps).toEqual([]);
  });

  it('another member cannot save my envelope (XR-03)', async () => {
    const { template } = await leaseTemplate();
    const { envelope } = await use.use(ana(), template.id, { fills: people });
    await expect(
      service.saveFromEnvelope(outsider(), envelope.id, { name: 'Ajena' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('sharing and permissions (BR-05-01, BR-05-02)', () => {
  it('AC-05-04: a private template is not found for another member', async () => {
    const { template } = await leaseTemplate();
    await expect(service.get(beto(), template.id)).rejects.toMatchObject({ status: 404 });
    await expect(use.use(beto(), template.id, { fills: people })).rejects.toMatchObject({
      status: 404,
    });
    expect((await service.list(beto())).map((s) => s.template.id)).not.toContain(template.id);
  });

  it('AC-05-05: shared, others can use and duplicate but not edit or delete', async () => {
    const { template } = await leaseTemplate();
    await service.setShared(ana(), template.id, true);

    const shared = await service.list(beto(), { scope: 'shared' });
    const summary = shared.find((s) => s.template.id === template.id);
    expect(summary).toMatchObject({ canEdit: false, gaps: [] });

    await use.use(beto(), template.id, { fills: people });
    const copy = await service.duplicate(beto(), template.id);
    expect(copy).toMatchObject({
      name: `${template.name} (copia)`,
      ownerId: org.otherMember.id,
      shared: false,
    });
    expect((await service.get(beto(), copy.id)).fields).toHaveLength(6);

    await expect(service.update(beto(), template.id, { name: 'Mío' })).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.delete(beto(), template.id)).rejects.toMatchObject({ status: 403 });
    await expect(service.setShared(beto(), template.id, false)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('AC-05-06: an Admin edits a shared template and the event names them', async () => {
    const { template } = await leaseTemplate();
    await service.setShared(ana(), template.id, true);
    await service.update(admin(), template.id, { description: 'Revisado por gerencia' });
    const events = await db
      .select()
      .from(templateEvents)
      .where(
        and(
          eq(templateEvents.templateId, template.id),
          eq(templateEvents.type, 'template.updated'),
        ),
      );
    expect(events.at(-1)?.actor).toEqual({ kind: 'member', userId: org.owner.id });
    // Only the owner shares or unshares (FR-05-041).
    await expect(service.setShared(admin(), template.id, false)).rejects.toMatchObject({
      reason: 'onlyOwnerShares',
    });
  });
});

describe('limits (BR-05-07, BR-05-08)', () => {
  it('role keys stay stable on rename and unique per template', async () => {
    const template = await service.create(ana(), { name: `Claves ${randomUUID()}` });
    const a = await service.addRole(ana(), template.id, { name: 'Firmante', type: 'signer' });
    await service.updateRole(ana(), a.id, { name: 'Cliente' });
    const b = await service.addRole(ana(), template.id, { name: 'Firmante', type: 'signer' });
    const roles = (await service.get(ana(), template.id)).roles;
    expect(roles.map((r) => [r.key, r.name])).toEqual([
      ['firmante', 'Cliente'],
      ['firmante-2', 'Firmante'],
    ]);
    expect(b.key).toBe('firmante-2');
    await expect(
      service.addRole(ana(), template.id, { name: 'cliente', type: 'cc' }),
    ).rejects.toMatchObject({ reason: 'duplicateRoleName' });
  });

  it('turning routing on numbers roles that share one order (as FR-03-013)', async () => {
    const template = await service.create(ana(), { name: `Orden ${randomUUID()}` });
    await service.addRole(ana(), template.id, { name: 'Uno', type: 'signer' });
    await service.addRole(ana(), template.id, { name: 'Dos', type: 'signer' });
    await service.update(ana(), template.id, { routingEnabled: true });
    const roles = (await service.get(ana(), template.id)).roles;
    expect(roles.map((r) => [r.name, r.routingOrder])).toEqual([
      ['Uno', 1],
      ['Dos', 2],
    ]);
  });

  it('names are unique among what the member sees', async () => {
    const template = await service.create(ana(), { name: `Único ${randomUUID()}` });
    await expect(
      service.create(ana(), { name: template.name.toUpperCase() }),
    ).rejects.toMatchObject({ reason: 'templateNameTaken' });
  });

  it(`an organization holds at most ${LIMITS.maxTemplatesPerOrganization} templates`, async () => {
    const full = await createTenant(db, 'Llena');
    await db.insert(templates).values(
      Array.from({ length: LIMITS.maxTemplatesPerOrganization }, (_, i) => ({
        organizationId: full.organizationId,
        ownerId: full.member.id,
        name: `t${i}`,
      })),
    );
    await expect(
      service.create(actor(full.member.id, 'member', full), { name: 'Una más' }),
    ).rejects.toMatchObject({ reason: 'tooManyTemplates' });
  });
});
