import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { apiKeys, auditEvents, envelopes, recipients, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  SigningLinks,
  uploadKey,
  type Actor,
  type ApiClientActor,
  type EnvelopeNotification,
  type Notifier,
  type StorageService,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { API_SCOPES, type ApiKeyMode } from '@signatrak/shared/domain';
import { DocumentsService } from './documents.service';
import { DraftEditorService } from './draft-editor.service';
import { EnvelopeLifecycleService } from './envelope-lifecycle.service';
import { EnvelopesService } from './envelopes.service';
import { PublicEnvelopesService, sendKeyFor } from './public-envelopes.service';
import { TemplatesService } from './templates/templates.service';
import { TemplateUseService } from './templates/template-use.service';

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
const sent: EnvelopeNotification[] = [];
const notifier = {
  enqueue: async (_tx: unknown, n: readonly EnvelopeNotification[]) => void sent.push(...n),
} as Notifier;
const links = new SigningLinks({
  SIGNING_TOKEN_SECRET: 's'.repeat(32),
  WEB_ORIGIN: 'https://app.test',
});

const NO_SMS = {};
const audit = new AuditService(db);
const envelopesService = new EnvelopesService(db);
const documentsService = new DocumentsService(db, storage, envelopesService);
const templatesService = new TemplatesService(db, storage, documentsService, NO_SMS);
const templateUse = new TemplateUseService(db, storage, templatesService, documentsService, NO_SMS);
const drafts = new DraftEditorService(db, storage, NO_SMS);
const lifecycle = new EnvelopeLifecycleService(db, audit, notifier, links, storage);
const service = new PublicEnvelopesService(db, storage, audit, lifecycle, drafts, templateUse);

let org: Tenant;
let otherOrg: Tenant;
let live: ApiClientActor;
let test: ApiClientActor;
let foreign: ApiClientActor;

const ana = (): Actor => ({
  kind: 'member',
  userId: org.member.id,
  organizationId: org.organizationId,
  role: 'member',
});

async function keyFor(tenant: Tenant, mode: ApiKeyMode): Promise<ApiClientActor> {
  const [row] = await db
    .insert(apiKeys)
    .values({
      organizationId: tenant.organizationId,
      name: `Clave ${mode}`,
      mode,
      prefix: randomUUID().slice(0, 8),
      secretHash: randomUUID(),
      scopes: [...API_SCOPES],
      sendAsUserId: tenant.member.id,
      createdBy: tenant.owner.id,
    })
    .returning();
  return {
    kind: 'api',
    apiKeyId: row.id,
    organizationId: tenant.organizationId,
    scopes: [...API_SCOPES],
    mode,
    sendAsUserId: tenant.member.id,
  };
}

async function upload(): Promise<string> {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  const id = randomUUID();
  objects.set(uploadKey(org.organizationId, id), await doc.save());
  return id;
}

/** "Contrato laboral": one signer role `empleado` and a required sender field `salario`. */
async function employmentTemplate(shared = true) {
  const template = await templatesService.create(ana(), {
    name: `Contrato laboral ${randomUUID().slice(0, 6)}`,
  });
  const doc = await templatesService.addDocument(ana(), template.id, {
    uploadId: await upload(),
    name: 'Contrato.pdf',
  });
  const role = await templatesService.addRole(ana(), template.id, {
    name: 'Empleado',
    type: 'signer',
  });
  const box = { page: 1, x: 72, width: 180, height: 40 };
  await templatesService.upsertFields(ana(), template.id, [
    { documentId: doc.id, roleId: role.id, type: 'signature', y: 100, ...box },
  ]);
  await templatesService.upsertSenderFields(ana(), template.id, [
    { documentId: doc.id, key: 'salario', type: 'text', label: 'Salario', y: 200, ...box },
  ]);
  if (shared) await templatesService.setShared(ana(), template.id, true);
  return template;
}

const employee = [{ key: 'empleado', name: 'Carlos Pérez', email: 'carlos@correo.pa' }];

beforeAll(async () => {
  org = await createTenant(db, 'Recursos');
  otherOrg = await createTenant(db, 'Otra');
  live = await keyFor(org, 'live');
  test = await keyFor(org, 'test');
  foreign = await keyFor(otherOrg, 'live');
});
afterAll(() => handle.pool.end());

describe('templates for API keys (D6, FR-08-063)', () => {
  it('lists shared templates only; a private one is not found', async () => {
    const shared = await employmentTemplate(true);
    const own = await employmentTemplate(false);
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await templatesService.listPage(live, {}, 1, cursor);
      ids.push(...page.items.map((s) => s.template.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(ids).toContain(shared.id);
    expect(ids).not.toContain(own.id);
    await expect(templatesService.get(live, own.id)).rejects.toMatchObject({ status: 404 });
    await expect(templatesService.get(foreign, shared.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('creating envelopes by API (BR-08-02, BR-08-03, D5)', () => {
  it('makes the send-as member the sender and keeps role keys and metadata', async () => {
    const template = await employmentTemplate();
    const envelope = await service.create(live, {
      templateId: template.id,
      fills: employee,
      fields: [{ key: 'salario', value: '1,250.00' }],
      metadata: { employeeId: 'E-1042' },
      settings: { subject: 'Su contrato', expiryDays: 10 },
    });
    expect(envelope).toMatchObject({
      status: 'draft',
      senderId: org.member.id,
      createdByApiKeyId: live.apiKeyId,
      livemode: true,
      metadata: { employeeId: 'E-1042' },
      subject: 'Su contrato',
      expiryDays: 10,
    });
    const parts = (await service.parts(live, [envelope.id])).get(envelope.id);
    expect(parts?.recipients.map((r) => r.roleKey)).toEqual(['empleado']);
    expect(parts?.senderFields.map((f) => [f.key, f.value])).toEqual([['salario', '1,250.00']]);
  });

  it('BR-08-02: an unknown role key refuses the whole request', async () => {
    const template = await employmentTemplate();
    await expect(
      service.create(live, { templateId: template.id, fills: [{ ...employee[0], key: 'jefe' }] }),
    ).rejects.toMatchObject({ reason: 'unknownRole', params: { key: 'jefe' } });
  });

  it('BR-08-04: send:true sends, and the trail names the key (FR-08-007)', async () => {
    const template = await employmentTemplate();
    const envelope = await service.create(live, {
      templateId: template.id,
      fills: employee,
      fields: [{ key: 'salario', value: '900.00' }],
      send: true,
      idempotencyKey: 'pedido-1',
    });
    expect(envelope.status).toBe('sent');
    expect(envelope.sendIdempotencyKey).toBe(sendKeyFor('pedido-1'));
    const [first] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.envelopeId, envelope.id))
      .orderBy(asc(auditEvents.seq))
      .limit(1);
    expect(first.actor).toMatchObject({ kind: 'api', apiKeyId: live.apiKeyId });
  });

  it('BR-08-04: a send that fails the checks leaves no draft behind', async () => {
    const template = await employmentTemplate();
    const before = await db.select({ id: envelopes.id }).from(envelopes);
    await expect(
      service.create(live, { templateId: template.id, fills: employee, send: true }),
    ).rejects.toMatchObject({ reason: 'cannotSend' });
    const after = await db.select({ id: envelopes.id }).from(envelopes);
    expect(after.length).toBe(before.length);
  });
});

describe('test and live mode (D4, FR-08-063)', () => {
  it('each mode sees only its own envelopes', async () => {
    const template = await employmentTemplate();
    const testEnvelope = await service.create(test, { templateId: template.id, fills: employee });
    expect(testEnvelope.livemode).toBe(false);
    await expect(service.get(live, testEnvelope.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.get(foreign, testEnvelope.id)).rejects.toMatchObject({ status: 404 });
    expect((await service.get(test, testEnvelope.id)).id).toBe(testEnvelope.id);
    const page = await service.list(live, {}, 100);
    expect(page.items.some((e) => e.id === testEnvelope.id)).toBe(false);
  });
});

describe('listing (FR-08-061)', () => {
  it('pages newest first and filters by metadata', async () => {
    const template = await employmentTemplate();
    const tag = randomUUID();
    const made: string[] = [];
    for (let i = 0; i < 3; i++) {
      const e = await service.create(live, {
        templateId: template.id,
        fills: employee,
        metadata: { batch: tag },
      });
      made.push(e.id);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await service.list(live, { metadata: { key: 'batch', value: tag } }, 2, cursor);
      seen.push(...page.items.map((e) => e.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual([...made].reverse());

    // Created in the same microsecond-precise instant: none is skipped or repeated.
    await db
      .update(envelopes)
      .set({ createdAt: sql`'2026-12-01 10:00:00.123456+00'::timestamptz` })
      .where(inArray(envelopes.id, made));
    const same: string[] = [];
    cursor = null;
    do {
      const page = await service.list(live, { metadata: { key: 'batch', value: tag } }, 1, cursor);
      same.push(...page.items.map((e) => e.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(same).toEqual([...made].sort().reverse());
    await expect(service.list(live, {}, 2, 'not-a-cursor')).rejects.toMatchObject({
      reason: 'cursorInvalid',
    });
  });
});

describe('recipients (FR-03-053)', () => {
  it('edits a draft recipient and refuses one of another envelope', async () => {
    const template = await employmentTemplate();
    const a = await service.create(live, { templateId: template.id, fills: employee });
    const b = await service.create(live, { templateId: template.id, fills: employee });
    const [recipient] = await db.select().from(recipients).where(eq(recipients.envelopeId, a.id));
    const fixed = await service.correctRecipient(live, a.id, recipient.id, {
      email: 'carlos.perez@correo.pa',
    });
    expect(fixed.email).toBe('carlos.perez@correo.pa');
    await expect(
      service.correctRecipient(live, b.id, recipient.id, { name: 'Otro' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
