import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { DEFAULT_FIELD_STYLE, type FieldStyle } from '@signatrak/shared/domain';
import { and, asc, eq } from 'drizzle-orm';
import { auditEvents, fields, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  SigningLinks,
  uploadKey,
  type Actor,
  type Notifier,
  type StorageService,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { DocumentsService } from '../documents.service';
import { DraftEditorService } from '../draft-editor.service';
import { EnvelopeLifecycleService } from '../envelope-lifecycle.service';
import { EnvelopesService } from '../envelopes.service';
import { TemplatesService } from './templates.service';
import { TemplateUseService } from './template-use.service';

/* FRD-05 amendment: sender fields (FR-05-050..059, BR-05-09..12, AC-05-13..17). */

const handle = connectTestDatabase();
const db: Database = handle.db;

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
const templatesService = new TemplatesService(db, storage, documentsService, NO_SMS);
const use = new TemplateUseService(db, storage, templatesService, documentsService, NO_SMS);
const editor = new DraftEditorService(db, storage, NO_SMS);
const notifier = { enqueue: async () => undefined } as unknown as Notifier;
const links = new SigningLinks({
  SIGNING_TOKEN_SECRET: 's'.repeat(32),
  WEB_ORIGIN: 'https://app.test',
});
const lifecycle = new EnvelopeLifecycleService(db, new AuditService(db), notifier, links, storage);

let org: Tenant;
const ana = (): Actor => ({
  kind: 'member',
  userId: org.member.id,
  organizationId: org.organizationId,
  role: 'member',
});

beforeAll(async () => {
  org = await createTenant(db, 'Recursos Humanos');
});
afterAll(() => handle.pool.end());

async function upload(pages = 3): Promise<string> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([612, 792]);
  const id = randomUUID();
  objects.set(uploadKey(org.organizationId, id), await doc.save());
  return id;
}

const box = (page: number, y: number) => ({ page, x: 72, y, width: 180, height: 20 });

/**
 * AC-05-13: "Contrato laboral" with Puesto (Texto, pages 1 and 3), Salario
 * (Número) and Fecha de inicio (Fecha, required), and an Empleado role.
 */
async function jobContract() {
  const template = await templatesService.create(ana(), {
    name: `Contrato laboral ${randomUUID().slice(0, 6)}`,
  });
  const doc = await templatesService.addDocument(ana(), template.id, {
    uploadId: await upload(3),
    name: 'Contrato.pdf',
  });
  const employee = await templatesService.addRole(ana(), template.id, {
    name: 'Empleado',
    type: 'signer',
  });
  await templatesService.upsertFields(ana(), template.id, [
    { documentId: doc.id, roleId: employee.id, type: 'signature', ...box(3, 600), height: 40 },
  ]);
  const first = await templatesService.upsertSenderFields(ana(), template.id, [
    { documentId: doc.id, type: 'text', label: 'Puesto', ...box(1, 100) },
    {
      documentId: doc.id,
      type: 'number',
      label: 'Salario',
      decimals: 2,
      required: false,
      ...box(1, 140),
    },
    { documentId: doc.id, type: 'date', label: 'Fecha de inicio', ...box(1, 180) },
  ]);
  // FR-05-052: the same key placed again on page 3.
  const all = await templatesService.upsertSenderFields(ana(), template.id, [
    { documentId: doc.id, key: 'puesto', type: 'text', label: 'Puesto', ...box(3, 100) },
  ]);
  return { template, doc, employee, first, all };
}

const employee = [{ key: 'empleado', name: 'Carlos Pérez', email: 'carlos@correo.pa' }];

async function senderRows(envelopeId: string) {
  return db
    .select()
    .from(fields)
    .where(and(eq(fields.envelopeId, envelopeId), eq(fields.filledBy, 'sender')))
    .orderBy(asc(fields.page), asc(fields.y));
}

describe('sender fields on a template (FR-05-050..052, BR-05-10)', () => {
  it('assigns keys from the first label and keeps one value per key', async () => {
    const { first, all, template } = await jobContract();
    expect(first.map((f) => f.key)).toEqual(['puesto', 'salario', 'fecha-de-inicio']);
    // The saved rows come back in request order.
    expect(all.map((f) => [f.key, f.page])).toEqual([['puesto', 3]]);

    const detail = await templatesService.get(ana(), template.id);
    expect(detail.fields).toHaveLength(1);
    expect(detail.senderFields).toHaveLength(4);
    expect(detail.senderFields.filter((f) => f.key === 'puesto')).toHaveLength(2);
  });

  it('keeps the key when the label is renamed and applies settings to every placement', async () => {
    const { template, doc, first } = await jobContract();
    const puesto = first.find((f) => f.key === 'puesto' && f.page === 1);
    await templatesService.upsertSenderFields(ana(), template.id, [
      {
        id: puesto?.id,
        documentId: doc.id,
        type: 'text',
        label: 'Cargo',
        maxLength: 80,
        ...box(1, 100),
      },
    ]);
    const placements = (await templatesService.get(ana(), template.id)).senderFields.filter(
      (f) => f.key === 'puesto',
    );
    expect(placements.map((f) => [f.label, f.maxLength])).toEqual([
      ['Cargo', 80],
      ['Cargo', 80],
    ]);
  });

  it('refuses a signer-only type for the sender and a sender-only type for a role', async () => {
    const { template, doc, employee: role } = await jobContract();
    await expect(
      templatesService.upsertSenderFields(ana(), template.id, [
        // @ts-expect-error a signature is never a sender field
        { documentId: doc.id, type: 'signature', label: 'Firma', ...box(2, 100) },
      ]),
    ).rejects.toMatchObject({ reason: 'invalidField' });
    await expect(
      templatesService.upsertFields(ana(), template.id, [
        { documentId: doc.id, roleId: role.id, type: 'date', ...box(2, 100) },
      ]),
    ).rejects.toMatchObject({ reason: 'invalidField', params: { issues: ['senderOnlyType'] } });
  });

  it('refuses a key that is not a slug and invalid settings', async () => {
    const { template, doc } = await jobContract();
    await expect(
      templatesService.upsertSenderFields(ana(), template.id, [
        { documentId: doc.id, key: 'Fecha Inicio', type: 'date', label: 'Fecha', ...box(2, 100) },
      ]),
    ).rejects.toMatchObject({ reason: 'invalidFieldKey' });
    await expect(
      templatesService.upsertSenderFields(ana(), template.id, [
        {
          documentId: doc.id,
          type: 'dropdown',
          label: 'Jornada',
          options: ['Completa'],
          ...box(2, 100),
        },
      ]),
    ).rejects.toMatchObject({
      reason: 'invalidSenderField',
      params: { issues: ['invalidOptions'] },
    });
  });

  it('duplicating a template copies its sender fields', async () => {
    const { template } = await jobContract();
    const copy = await templatesService.duplicate(ana(), template.id);
    const detail = await templatesService.get(ana(), copy.id);
    expect(detail.senderFields.map((f) => f.key).sort()).toEqual([
      'fecha-de-inicio',
      'puesto',
      'puesto',
      'salario',
    ]);
  });
});

describe('using a template with sender fields (FR-05-053, FR-05-059)', () => {
  it('AC-05-13: the values land on every placement of their key', async () => {
    const { template } = await jobContract();
    const { envelope } = await use.use(ana(), template.id, {
      fills: employee,
      fields: [
        { key: 'puesto', value: 'Asistente contable' },
        { key: 'salario', value: '1200' },
        { key: 'fecha-de-inicio', value: '2027-01-15' },
      ],
    });
    const rows = await senderRows(envelope.id);
    expect(rows.map((r) => [r.page, r.key, r.value])).toEqual([
      [1, 'puesto', 'Asistente contable'],
      [1, 'salario', '1200.00'],
      [1, 'fecha-de-inicio', '2027-01-15'],
      [3, 'puesto', 'Asistente contable'],
    ]);
    expect(rows.every((r) => r.recipientId === null)).toBe(true);
  });

  it('AC-05-17: an invalid value refuses the request, naming the key, and creates nothing', async () => {
    const { template } = await jobContract();
    await expect(
      use.use(ana(), template.id, { fills: employee, fields: [{ key: 'salario', value: 'mil' }] }),
    ).rejects.toMatchObject({
      reason: 'invalidFieldValue',
      params: { key: 'salario', issue: 'notANumber' },
    });
    await expect(
      use.use(ana(), template.id, { fills: employee, fields: [{ key: 'cargo', value: 'X' }] }),
    ).rejects.toMatchObject({ reason: 'unknownFieldKey', params: { key: 'cargo' } });
    const detail = await templatesService.get(ana(), template.id);
    expect(detail.template.timesUsed).toBe(0);
  });

  it('AC-05-17: a renamed label keeps answering to its key', async () => {
    const { template, doc, first } = await jobContract();
    const puesto = first.find((f) => f.key === 'puesto' && f.page === 1);
    await templatesService.upsertSenderFields(ana(), template.id, [
      { id: puesto?.id, documentId: doc.id, type: 'text', label: 'Cargo', ...box(1, 100) },
    ]);
    const { envelope } = await use.use(ana(), template.id, {
      fills: employee,
      fields: [{ key: 'puesto', value: 'Asistente' }],
    });
    const rows = await senderRows(envelope.id);
    expect(rows.filter((r) => r.key === 'puesto').map((r) => [r.label, r.value])).toEqual([
      ['Cargo', 'Asistente'],
      ['Cargo', 'Asistente'],
    ]);
  });

  it('a key left out takes its default', async () => {
    const { template, doc } = await jobContract();
    await templatesService.upsertSenderFields(ana(), template.id, [
      {
        documentId: doc.id,
        type: 'dropdown',
        label: 'Jornada',
        options: ['Completa', 'Parcial'],
        defaultValue: 'Completa',
        ...box(2, 100),
      },
    ]);
    const { envelope } = await use.use(ana(), template.id, { fills: employee });
    const rows = await senderRows(envelope.id);
    expect(rows.find((r) => r.key === 'jornada')?.value).toBe('Completa');
    expect(rows.find((r) => r.key === 'puesto')?.value).toBeNull();
  });
});

describe('sender values on a draft (FR-05-054, BR-05-09, BR-05-11)', () => {
  it('AC-09-12: a value too long for one of its boxes blocks sending until it is shorter', async () => {
    const { template } = await jobContract();
    const { envelope } = await use.use(ana(), template.id, {
      fills: employee,
      fields: [
        { key: 'puesto', value: 'Asistente '.repeat(30) },
        { key: 'fecha-de-inicio', value: '2027-01-15' },
      ],
    });
    const issue = { code: 'senderValueDoesNotFit', key: 'puesto', campo: 'Puesto' };
    expect(await lifecycle.sendIssues(ana(), envelope.id)).toEqual([issue]);
    await expect(lifecycle.send(ana(), envelope.id, randomUUID())).rejects.toMatchObject({
      reason: 'cannotSend',
      params: { issues: [issue] },
    });
    await editor.setSenderFieldValues(ana(), envelope.id, [
      { key: 'puesto', value: 'Asistente contable' },
    ]);
    expect(await lifecycle.sendIssues(ana(), envelope.id)).toEqual([]);
  });

  it('AC-09-14: values, names and options that cannot print block sending', async () => {
    const { template, doc, employee: role } = await jobContract();
    await templatesService.upsertFields(ana(), template.id, [
      { documentId: doc.id, roleId: role.id, type: 'name', ...box(2, 300) },
      {
        documentId: doc.id,
        roleId: role.id,
        type: 'dropdown',
        label: 'Turno',
        options: ['Día ☀', 'Noche'],
        ...box(2, 400),
      },
    ]);
    const { envelope } = await use.use(ana(), template.id, {
      fills: [{ ...employee[0], name: 'Carlos 李' }],
      fields: [
        { key: 'puesto', value: 'Jefe 😀' },
        { key: 'fecha-de-inicio', value: '2027-01-15' },
      ],
    });
    expect(await lifecycle.sendIssues(ana(), envelope.id)).toEqual([
      { code: 'senderValueUnprintable', key: 'puesto', campo: 'Puesto', caracteres: '😀' },
      expect.objectContaining({ code: 'nameUnprintable', nombre: 'Carlos 李', caracteres: '李' }),
      expect.objectContaining({ code: 'optionUnprintable', campo: 'Turno', caracteres: '☀' }),
    ]);
  });

  it('BR-09-11: a name that is printed nowhere on the pages does not block sending', async () => {
    const { template } = await jobContract(); // no Nombre field
    const { envelope } = await use.use(ana(), template.id, {
      fills: [{ ...employee[0], name: 'Carlos 李' }],
      fields: [
        { key: 'puesto', value: 'Jefe' },
        { key: 'fecha-de-inicio', value: '2027-01-15' },
      ],
    });
    expect(await lifecycle.sendIssues(ana(), envelope.id)).toEqual([]);
  });

  it('AC-05-14: an empty required value blocks sending; filling it unblocks', async () => {
    const { template } = await jobContract();
    const { envelope } = await use.use(ana(), template.id, {
      fills: employee,
      fields: [{ key: 'puesto', value: 'Asistente contable' }],
    });
    expect(await lifecycle.sendIssues(ana(), envelope.id)).toEqual([
      { code: 'senderFieldMissing', key: 'fecha-de-inicio', campo: 'Fecha de inicio' },
    ]);

    const saved = await editor.setSenderFieldValues(ana(), envelope.id, [
      { key: 'fecha-de-inicio', value: '2027-01-15' },
    ]);
    expect(saved.find((f) => f.key === 'fecha-de-inicio')?.value).toBe('2027-01-15');
    expect(await lifecycle.sendIssues(ana(), envelope.id)).toEqual([]);

    await lifecycle.send(ana(), envelope.id, `send-${randomUUID()}`);
    // BR-05-09: locked at send.
    await expect(
      editor.setSenderFieldValues(ana(), envelope.id, [{ key: 'puesto', value: 'Gerente' }]),
    ).rejects.toMatchObject({ status: 409 });

    // The audit trail shows what the sender filled, once per key.
    const [sentEvent] = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.envelopeId, envelope.id), eq(auditEvents.type, 'envelope.sent')));
    expect((sentEvent.payload as { senderFields: unknown }).senderFields).toEqual([
      { key: 'puesto', label: 'Puesto', value: 'Asistente contable' },
      { key: 'salario', label: 'Salario', value: null },
      { key: 'fecha-de-inicio', label: 'Fecha de inicio', value: '2027-01-15' },
    ]);
  });

  it('checks values against their type and refuses unknown keys', async () => {
    const { template } = await jobContract();
    const { envelope } = await use.use(ana(), template.id, { fills: employee });
    await expect(
      editor.setSenderFieldValues(ana(), envelope.id, [
        { key: 'fecha-de-inicio', value: '15/01/2027' },
      ]),
    ).rejects.toMatchObject({ reason: 'invalidFieldValue', params: { issue: 'notADate' } });
    await expect(
      editor.setSenderFieldValues(ana(), envelope.id, [{ key: 'otro', value: 'x' }]),
    ).rejects.toMatchObject({ reason: 'unknownFieldKey' });
  });

  it('FR-05-055: an envelope without a template can have sender fields; a new placement of a key shows its value', async () => {
    const draft = await envelopesService.createDraft(ana(), { title: 'Sin plantilla' });
    const { document: doc } = await documentsService.register(ana(), draft.id, {
      uploadId: await upload(2),
      name: 'Acuerdo.pdf',
    });
    const [monto] = await editor.upsertSenderFields(ana(), draft.id, [
      {
        documentId: doc.id,
        type: 'number',
        label: 'Monto',
        decimals: 2,
        defaultValue: '50',
        ...box(1, 100),
      },
    ]);
    expect(monto).toMatchObject({ key: 'monto', value: '50.00' });

    await editor.setSenderFieldValues(ana(), draft.id, [{ key: 'monto', value: '75.5' }]);
    await editor.upsertSenderFields(ana(), draft.id, [
      {
        documentId: doc.id,
        key: 'monto',
        type: 'number',
        label: 'Monto',
        decimals: 2,
        ...box(2, 100),
      },
    ]);
    expect((await senderRows(draft.id)).map((f) => [f.page, f.value])).toEqual([
      [1, '75.50'],
      [2, '75.50'],
    ]);

    // A value the new settings no longer allow is cleared.
    await editor.upsertSenderFields(ana(), draft.id, [
      {
        id: monto.id,
        documentId: doc.id,
        type: 'number',
        label: 'Monto',
        decimals: 2,
        maxValue: 10,
        ...box(1, 100),
      },
    ]);
    expect((await senderRows(draft.id)).map((f) => f.value)).toEqual([null, null]);
  });
});

describe('saving and duplicating envelopes with sender fields', () => {
  it('FR-05-058: "Guardar como plantilla" keeps the fields and defaults, never the values', async () => {
    const { template } = await jobContract();
    const { envelope } = await use.use(ana(), template.id, {
      fills: employee,
      fields: [{ key: 'puesto', value: 'Asistente contable' }],
    });
    const saved = await templatesService.saveFromEnvelope(ana(), envelope.id, {
      name: `Desde sobre ${randomUUID().slice(0, 6)}`,
    });
    const detail = await templatesService.get(ana(), saved.id);
    expect(detail.senderFields).toHaveLength(4);
    expect(detail.senderFields.every((f) => f.roleId === null)).toBe(true);
    expect(detail.fields).toHaveLength(1);
  });

  it('FR-03-056: duplicating an envelope keeps its sender fields and values', async () => {
    const { template } = await jobContract();
    const { envelope } = await use.use(ana(), template.id, {
      fills: employee,
      fields: [{ key: 'puesto', value: 'Asistente contable' }],
    });
    const copy = await lifecycle.duplicate(ana(), envelope.id);
    const rows = await senderRows(copy.id);
    expect(rows.filter((r) => r.key === 'puesto').map((r) => r.value)).toEqual([
      'Asistente contable',
      'Asistente contable',
    ]);
  });
});

describe('signer Lista (FR-03-020, FR-03-023)', () => {
  const jornada = ['Tiempo completo', 'Medio tiempo'];

  it('a role gets a Lista with 2 to 20 options, which travel to the envelope and its copy', async () => {
    const { template, doc, employee: role } = await jobContract();
    await expect(
      templatesService.upsertFields(ana(), template.id, [
        { documentId: doc.id, roleId: role.id, type: 'dropdown', options: ['Una'], ...box(2, 300) },
      ]),
    ).rejects.toMatchObject({ reason: 'invalidField', params: { issues: ['invalidOptions'] } });

    const [saved] = await templatesService.upsertFields(ana(), template.id, [
      {
        documentId: doc.id,
        roleId: role.id,
        type: 'dropdown',
        label: 'Jornada',
        options: [' Tiempo completo ', 'Medio tiempo'],
        ...box(2, 300),
      },
    ]);
    expect(saved.options).toEqual(jornada);

    const { envelope } = await use.use(ana(), template.id, { fills: employee });
    const signerLista = async (envelopeId: string) =>
      (
        await db
          .select()
          .from(fields)
          .where(and(eq(fields.envelopeId, envelopeId), eq(fields.type, 'dropdown')))
      ).map((f) => [f.filledBy, f.options]);
    expect(await signerLista(envelope.id)).toEqual([['signer', jornada]]);

    const copy = await lifecycle.duplicate(ana(), envelope.id);
    expect(await signerLista(copy.id)).toEqual([['signer', jornada]]);
  });

  it('options belong to a Lista only', async () => {
    const { template, doc, employee: role } = await jobContract();
    const [text] = await templatesService.upsertFields(ana(), template.id, [
      {
        documentId: doc.id,
        roleId: role.id,
        type: 'text',
        label: 'Cargo',
        options: jornada,
        ...box(2, 340),
        height: 40,
      },
    ]);
    expect(text.options).toBeNull();
  });
});

describe('field styles (FRD-09)', () => {
  const blue = { ...DEFAULT_FIELD_STYLE, colour: 'blue' as const, bold: true };

  it('AC-09-06, AC-09-07, FR-09-031: each placement keeps its style in every copy', async () => {
    const { template, doc, employee: role, all } = await jobContract();
    await templatesService.upsertFields(ana(), template.id, [
      { documentId: doc.id, roleId: role.id, type: 'name', style: { size: 14 }, ...box(2, 300) },
    ]);
    // "Puesto" is on pages 1 and 3; only page 3 is styled.
    await templatesService.upsertSenderFields(ana(), template.id, [
      {
        id: all[0].id,
        documentId: doc.id,
        type: 'text',
        label: 'Puesto',
        style: blue,
        ...box(3, 100),
      },
    ]);
    const stylesOf = (rows: { key: string | null; type: string; page: number; style: unknown }[]) =>
      rows
        .filter((r) => r.key === 'puesto' || r.type === 'name')
        .sort((a, b) => a.page - b.page)
        .map((r) => r.style);
    const expected = [null, { ...DEFAULT_FIELD_STYLE, size: 14 }, blue];
    const templateStyles = async (id: string) => {
      const t = await templatesService.get(ana(), id);
      return stylesOf([...t.fields, ...t.senderFields]);
    };
    const envelopeStyles = async (id: string) =>
      stylesOf(await db.select().from(fields).where(eq(fields.envelopeId, id)));

    expect(await templateStyles(template.id)).toEqual(expected);
    const copied = await templatesService.duplicate(ana(), template.id);
    expect(await templateStyles(copied.id)).toEqual(expected);

    const { envelope } = await use.use(ana(), template.id, { fills: employee });
    expect(await envelopeStyles(envelope.id)).toEqual(expected);
    const again = await lifecycle.duplicate(ana(), envelope.id);
    expect(await envelopeStyles(again.id)).toEqual(expected);
    const saved = await templatesService.saveFromEnvelope(ana(), envelope.id, {
      name: `Con estilo ${randomUUID().slice(0, 6)}`,
    });
    expect(await templateStyles(saved.id)).toEqual(expected);
  });

  it('AC-09-10: a style the type does not allow is refused and nothing is saved', async () => {
    const { template, doc, employee: role } = await jobContract();
    const before = (await templatesService.get(ana(), template.id)).fields.length;
    await expect(
      templatesService.upsertFields(ana(), template.id, [
        { documentId: doc.id, roleId: role.id, type: 'name', ...box(2, 300) },
        {
          documentId: doc.id,
          roleId: role.id,
          type: 'signature',
          style: { bold: true },
          ...box(2, 400),
          height: 40,
        },
      ]),
    ).rejects.toMatchObject({ reason: 'invalidFieldStyle', params: { index: 1 } });
    expect((await templatesService.get(ana(), template.id)).fields).toHaveLength(before);
  });

  it('FR-09-007, FR-09-009: a draft field takes a style and goes back to the default', async () => {
    const { template } = await jobContract();
    const { envelope } = await use.use(ana(), template.id, { fills: employee });
    const [row] = await senderRows(envelope.id);
    const save = async (style: Partial<FieldStyle> | null) => {
      const [saved] = await editor.upsertSenderFields(ana(), envelope.id, [
        {
          id: row.id,
          documentId: row.documentId,
          type: 'text',
          label: 'Puesto',
          style,
          ...box(1, 100),
        },
      ]);
      return saved.style;
    };
    expect(await save(blue)).toEqual(blue);
    expect(await save(null)).toBeNull();
  });
});
