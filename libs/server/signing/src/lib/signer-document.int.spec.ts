import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createCanvas } from '@napi-rs/canvas';
import {
  adoptedSignatures,
  auditEvents,
  consents,
  fields,
  recipients,
  rememberedSignatures,
  users,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  pageImageKey,
  type EnvelopeNotification,
  type StorageService,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import {
  env,
  links,
  memoryStorage,
  recordingNotifier,
  sentEnvelope,
  type SignerSpec,
} from '../testing/fixtures';
import { SignerAccess } from './signer-access';
import { SignerIdentityService } from './signer-identity.service';
import { RememberedSignatures } from './remembered-signatures';
import { SignerDocumentService } from './signer-document.service';
import { SignerSessionRequired } from './signing-errors';

/** FR-02-030: only presigned logo URLs are needed here. */
const fakeLogoStorage = {
  presignDownload: async (key: string) => `https://storage.test/${key}`,
} as unknown as StorageService;
const handle = connectTestDatabase();
const db: Database = handle.db;
const notifier = recordingNotifier();
const { storage, objects } = memoryStorage();
const audit = new AuditService(db);
const access = new SignerAccess(db, links);
const identity = new SignerIdentityService(
  db,
  env,
  access,
  audit,
  notifier,
  links,
  fakeLogoStorage,
);
const service = new SignerDocumentService(
  db,
  access,
  audit,
  storage,
  new RememberedSignatures(db, storage),
);

let org: Tenant;
let png: Buffer;
beforeAll(async () => {
  org = await createTenant(db, 'Acme');
  const canvas = createCanvas(300, 100);
  canvas.getContext('2d').fillRect(20, 40, 260, 4);
  png = await canvas.encode('png');
});
afterAll(() => handle.pool.end());
beforeEach(() => {
  notifier.sent.length = 0;
});

/** A signer who has verified with a code; returns their request context. */
async function signIn(signers: SignerSpec[], who = signers[0].name) {
  const e = await sentEnvelope(db, org, signers);
  const token = e.tokens[who];
  await identity.sendCode({ token });
  const code = (
    notifier.sent.at(-1) as Extract<EnvelopeNotification, { kind: 'verification_code' }>
  ).code;
  const { sessionSecret } = await identity.verify({ token }, code);
  const request = { token, sessionSecret, ip: '200.1.2.3', userAgent: 'Prueba/1.0' };
  return {
    e,
    request,
    mine: e.fields.filter((f) => f.recipientId === e.signers.find((s) => s.name === who)?.id),
  };
}

/** Verifies `who` on an envelope already made. */
async function signInTo(e: Awaited<ReturnType<typeof sentEnvelope>>, who: string) {
  const token = e.tokens[who];
  await identity.sendCode({ token });
  const code = (
    notifier.sent.at(-1) as Extract<EnvelopeNotification, { kind: 'verification_code' }>
  ).code;
  const { sessionSecret } = await identity.verify({ token }, code);
  return { request: { token, sessionSecret, ip: '200.1.2.3', userAgent: 'Prueba/1.0' } };
}

const events = (envelopeId: string, type: string) =>
  db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.envelopeId, envelopeId), eq(auditEvents.type, type)));

async function reasonOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { reason?: string; status?: number };
  }
  throw new Error('expected a rejection');
}

describe('consent (FR-04-020)', () => {
  it('AC-04-04: signing is refused until consent; consent is recorded once with evidence', async () => {
    const { e, request, mine } = await signIn([{ name: 'Maria' }]);
    expect(
      (await reasonOf(service.adoptSignature(request, 'signature', { method: 'draw', image: png })))
        .reason,
    ).toBe('consentRequired');
    expect((await reasonOf(service.fillField(request, mine[0].id, {}))).reason).toBe(
      'consentRequired',
    );

    await service.consent(request);
    await service.consent(request);
    const rows = await db.select().from(consents).where(eq(consents.recipientId, e.signers[0].id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ip: '200.1.2.3', userAgent: 'Prueba/1.0' });
    expect(await events(e.envelope.id, 'recipient.consented')).toHaveLength(1);

    await service.adoptSignature(request, 'signature', { method: 'draw', image: png });
    const { field } = await service.fillField(request, mine[0].id, {});
    expect(field.filled).toBe(true);
  });

  it('BR-04-05: nothing works without a verified session', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    const request = { token: e.tokens['Maria'], sessionSecret: null };
    expect(await reasonOf(service.consent(request))).toBeInstanceOf(SignerSessionRequired);
    expect(await reasonOf(service.envelope(request))).toBeInstanceOf(SignerSessionRequired);
  });
});

describe('review (FR-04-021..024, BR-04-06)', () => {
  it('FR-04-022: returns the message, documents and only the signer’s own fields', async () => {
    const { e, request } = await signIn([
      { name: 'Maria', fields: [{ type: 'signature' }, { type: 'text', required: false }] },
      { name: 'Jose', fields: [{ type: 'signature' }, { type: 'initials' }] },
    ]);
    const view = await service.envelope(request);
    expect(view).toMatchObject({
      title: 'Contrato de servicios',
      message: 'Por favor firme el contrato.',
      senderName: org.owner.name,
      signer: { name: 'Maria', defaultInitials: 'M' },
      consented: false,
      documents: [{ id: e.document.id, name: 'contrato.pdf', pages: expect.any(Array) }],
      signatures: { signature: null, initials: null },
      progress: { total: 2, completed: 0, canFinish: false },
      preview: { name: 'Maria', dateSigned: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4}$/) },
    });
    expect(view.fields).toHaveLength(2);
    const jose = e.signers[1];
    expect(JSON.stringify(view)).not.toContain(jose.id);
    expect(JSON.stringify(view)).not.toContain(jose.email);
  });

  it('AC-05-15 / FR-05-056: sender values are shown as printed text, not as fields', async () => {
    const { e, request } = await signIn([{ name: 'Carlos', fields: [{ type: 'signature' }] }]);
    const sender = (
      key: string,
      type: 'text' | 'number' | 'date',
      y: number,
      value: string | null,
    ) => ({
      organizationId: org.organizationId,
      envelopeId: e.envelope.id,
      documentId: e.document.id,
      filledBy: 'sender' as const,
      recipientId: null,
      key,
      label: key === 'salario' ? 'Salario' : key,
      type,
      decimals: type === 'number' ? 2 : null,
      page: 1,
      x: 50,
      y,
      width: 200,
      height: 20,
      value,
    });
    await db
      .insert(fields)
      .values([
        sender('salario', 'number', 400, '1200.00'),
        sender('fecha-de-inicio', 'date', 440, '2027-01-15'),
        sender('notas', 'text', 480, null),
      ]);

    const view = await service.envelope(request);
    expect(view.senderValues.map((v) => [v.label, v.text])).toEqual([
      ['Salario', '1,200.00'],
      ['fecha-de-inicio', '15/01/2027'],
    ]);
    // Only the signer's own fields count toward "Finalizar firma".
    expect(view.fields).toHaveLength(1);
    expect(view.progress.total).toBe(1);
  });

  it('FR-04-022: page images are scoped to the envelope; FR-04-024 the original is audited', async () => {
    const { e, request } = await signIn([{ name: 'Maria' }]);
    objects.set(pageImageKey(org.organizationId, e.document.id, 1), png);
    expect(await service.pageImageUrl(request, e.document.id, 1)).toContain('/pages/');
    expect((await reasonOf(service.pageImageUrl(request, e.document.id, 3))).status).toBe(404);

    const other = await sentEnvelope(db, org, [{ name: 'Otro' }]);
    expect((await reasonOf(service.pageImageUrl(request, other.document.id, 1))).status).toBe(404);

    const url = await service.originalUrl(request, e.document.id);
    expect(url).toContain('name=contrato.pdf');
    expect(await events(e.envelope.id, 'document.downloaded')).toHaveLength(1);
  });
});

describe('finished signers’ fields (FR-04-025, BR-04-14)', () => {
  /** Ana's Cargo, Casilla and Firma, filled as she would have before finishing. */
  async function fillAna(e: Awaited<ReturnType<typeof sentEnvelope>>) {
    const ana = e.signers[0];
    const [adopted] = await db
      .insert(adoptedSignatures)
      .values({
        organizationId: ana.organizationId,
        envelopeId: e.envelope.id,
        recipientId: ana.id,
        kind: 'signature',
        method: 'draw',
        storageKey: `signatures/${ana.id}.png`,
      })
      .returning();
    const now = new Date();
    for (const f of e.fields.filter((f) => f.recipientId === ana.id)) {
      const set =
        f.type === 'signature'
          ? { adoptedSignatureId: adopted.id, filledAt: now }
          : { value: f.type === 'checkbox' ? 'true' : 'Gerente', filledAt: now };
      await db.update(fields).set(set).where(eq(fields.id, f.id));
    }
    return ana;
  }
  const anaFields: SignerSpec['fields'] = [
    { type: 'text' },
    { type: 'checkbox', required: false },
    { type: 'signature' },
  ];

  it('AC-04-17: with routing, the next signer sees what a finished signer completed, read-only', async () => {
    const e = await sentEnvelope(
      db,
      org,
      [
        { name: 'Ana', order: 1, status: 'signed', fields: anaFields },
        { name: 'Beto', order: 2, fields: [{ type: 'signature' }] },
      ],
      { routing: true },
    );
    await fillAna(e);
    const { request } = await signInTo(e, 'Beto');
    const view = await service.envelope(request);

    expect(view.completedFields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'text', text: 'Gerente', signerName: 'Ana' }),
        expect.objectContaining({ kind: 'check', signerName: 'Ana' }),
        expect.objectContaining({
          kind: 'image',
          imageUrl: expect.stringContaining('signatures/'),
          signerName: 'Ana',
        }),
      ]),
    );
    expect(view.completedFields).toHaveLength(3);
    // Not fields: Beto's progress counts only his own, and Ana's stay out of reach (AC-04-13).
    expect(view.fields).toHaveLength(1);
    expect(view.progress.total).toBe(1);
    const anaText = e.fields.find((f) => f.recipientId === e.signers[0].id && f.type === 'text');
    await service.consent(request);
    const err = await reasonOf(service.fillField(request, anaText?.id ?? '', { value: 'x' }));
    expect(err.status).toBe(404);
    expect(JSON.stringify(view.completedFields)).not.toContain(e.signers[0].email);
  });

  it('AC-04-18: a signer who has not finished shows nothing, until they finish', async () => {
    const e = await sentEnvelope(db, org, [
      { name: 'Ana', fields: anaFields },
      { name: 'Beto', fields: [{ type: 'signature' }] },
    ]);
    const ana = await fillAna(e);
    const { request } = await signInTo(e, 'Beto');

    const before = await service.envelope(request);
    expect(before.completedFields).toEqual([]);
    expect(JSON.stringify(before)).not.toContain('Gerente');

    await db.update(recipients).set({ status: 'signed' }).where(eq(recipients.id, ana.id));
    const after = await service.envelope(request);
    expect(after.completedFields.map((f) => f.kind).sort()).toEqual(['check', 'image', 'text']);
  });
});

describe('adopt and fill (FR-04-030..036, BR-04-08, BR-04-09)', () => {
  async function ready(spec: SignerSpec[]) {
    const ctx = await signIn(spec);
    await service.consent(ctx.request);
    return ctx;
  }

  it('AC-04-05: a typed signature adopted once signs three fields with one tap each', async () => {
    const { e, request, mine } = await ready([
      {
        name: 'Maria',
        fields: [{ type: 'signature' }, { type: 'signature' }, { type: 'signature' }],
      },
    ]);
    expect((await reasonOf(service.fillField(request, mine[0].id, {}))).reason).toBe(
      'signatureNotAdopted',
    );
    const adopted = await service.adoptSignature(request, 'signature', {
      method: 'type',
      image: png,
      font: 'caveat',
      typedText: 'Maria',
    });
    expect(adopted).toMatchObject({ kind: 'signature', method: 'type', font: 'caveat' });
    expect([...objects.keys()].some((k) => k.includes(`/signatures/${e.envelope.id}/`))).toBe(true);

    for (const f of mine) {
      const { field } = await service.fillField(request, f.id, {});
      expect(field).toMatchObject({ filled: true, adoptedSignatureId: adopted.id });
    }
    const signed = await events(e.envelope.id, 'field.signed');
    expect(signed).toHaveLength(3);
    expect(signed[0]).toMatchObject({ ip: '200.1.2.3', userAgent: 'Prueba/1.0' });
  });

  it('BR-04-08: refuses an image over 2 MB or of another type, and unknown fonts', async () => {
    const { request } = await ready([{ name: 'Maria' }]);
    const big = Buffer.alloc(2 * 1024 * 1024 + 1);
    png.copy(big);
    expect(
      (
        await reasonOf(
          service.adoptSignature(request, 'signature', { method: 'upload', image: big }),
        )
      ).reason,
    ).toBe('signatureTooLarge');
    expect(
      (
        await reasonOf(
          service.adoptSignature(request, 'signature', {
            method: 'upload',
            image: new TextEncoder().encode('GIF89a...'),
          }),
        )
      ).reason,
    ).toBe('signatureInvalidType');
    expect(
      (
        await reasonOf(
          service.adoptSignature(request, 'initials', {
            method: 'type',
            image: png,
            font: 'comic-sans',
            typedText: 'M',
          }),
        )
      ).reason,
    ).toBe('invalidSignatureFont');
  });

  it('FR-04-031: initials are adopted separately from the signature', async () => {
    const { request, mine } = await ready([
      { name: 'Maria', fields: [{ type: 'signature' }, { type: 'initials' }] },
    ]);
    await service.adoptSignature(request, 'signature', { method: 'draw', image: png });
    const initials = mine.find((f) => f.type === 'initials');
    expect((await reasonOf(service.fillField(request, initials?.id ?? '', {}))).reason).toBe(
      'signatureNotAdopted',
    );
    await service.adoptSignature(request, 'initials', { method: 'draw', image: png });
    await service.fillField(request, initials?.id ?? '', {});
  });

  it('BR-04-09: Texto respects its max length, Casilla takes true or false; Nombre is not fillable', async () => {
    const { request, mine } = await ready([
      {
        name: 'Maria',
        fields: [{ type: 'text', maxLength: 5 }, { type: 'checkbox' }, { type: 'name' }],
      },
    ]);
    const [text, box, name] = mine;
    expect(
      (await reasonOf(service.fillField(request, text.id, { value: 'demasiado' }))).reason,
    ).toBe('textTooLong');
    const filled = await service.fillField(request, text.id, { value: 'Jefa' });
    expect(filled.field.value).toBe('Jefa');
    expect((await reasonOf(service.fillField(request, box.id, { value: 'si' }))).reason).toBe(
      'invalidCheckboxValue',
    );
    const ticked = await service.fillField(request, box.id, { value: 'true' });
    expect(ticked.progress).toMatchObject({ completed: 2, total: 2, canFinish: true });
    expect((await reasonOf(service.fillField(request, name.id, { value: 'x' }))).reason).toBe(
      'fieldNotFillable',
    );
  });

  it('AC-09-11: a Texto answer that would print below 6 pt is refused and nothing changes', async () => {
    const { request, mine } = await ready([
      { name: 'Maria', fields: [{ type: 'text' }, { type: 'signature' }] },
    ]);
    await service.fillField(request, mine[0].id, { value: 'Gerente general' });
    expect(
      (await reasonOf(service.fillField(request, mine[0].id, { value: 'Gerente '.repeat(20) })))
        .reason,
    ).toBe('textDoesNotFit');
    const kept = (await service.envelope(request)).fields.find((f) => f.id === mine[0].id);
    expect(kept?.value).toBe('Gerente general');
  });

  it('AC-09-14: an emoji in a Texto is refused by name; other alphabets are saved', async () => {
    const { request, mine } = await ready([
      { name: 'Maria', fields: [{ type: 'text' }, { type: 'signature' }] },
    ]);
    const refused = await reasonOf(service.fillField(request, mine[0].id, { value: 'Jefa 😀' }));
    expect(refused).toMatchObject({ reason: 'textUnprintable', params: { caracteres: '😀' } });
    const { field } = await service.fillField(request, mine[0].id, { value: 'Łukasz Иван' });
    expect(field.value).toBe('Łukasz Иван');
  });

  it('AC-04-16: a Lista takes one of its options, counts toward finishing and keeps it on a bad value', async () => {
    const options = ['Tiempo completo', 'Medio tiempo'];
    const { request, mine } = await ready([
      { name: 'Maria', fields: [{ type: 'dropdown', options }] },
    ]);
    const [lista] = mine;
    const view = await service.envelope(request);
    expect(view.fields.find((f) => f.id === lista.id)?.options).toEqual(options);

    const picked = await service.fillField(request, lista.id, { value: 'Medio tiempo' });
    expect(picked.field.value).toBe('Medio tiempo');
    expect(picked.progress).toMatchObject({ completed: 1, total: 1, canFinish: true });

    expect(
      (await reasonOf(service.fillField(request, lista.id, { value: 'Por horas' }))).reason,
    ).toBe('notAnOption');
    const after = await service.envelope(request);
    expect(after.fields.find((f) => f.id === lista.id)?.value).toBe('Medio tiempo');
  });

  it('AC-04-07: progress is kept when the signer leaves and verifies again', async () => {
    const { e, request, mine } = await ready([
      {
        name: 'Maria',
        fields: [{ type: 'text' }, { type: 'text' }, { type: 'text' }, { type: 'text' }],
      },
    ]);
    await service.fillField(request, mine[0].id, { value: 'uno' });
    await service.fillField(request, mine[1].id, { value: 'dos' });

    await identity.sendCode({ token: request.token }, new Date(Date.now() + 61_000));
    const code = (
      notifier.sent.at(-1) as Extract<EnvelopeNotification, { kind: 'verification_code' }>
    ).code;
    const again = await identity.verify(
      { token: request.token },
      code,
      new Date(Date.now() + 62_000),
    );
    const view = await service.envelope({
      token: request.token,
      sessionSecret: again.sessionSecret,
    });
    expect(
      view.fields
        .filter((f) => f.filled)
        .map((f) => f.value)
        .sort(),
    ).toEqual(['dos', 'uno']);
    expect(view.progress).toMatchObject({ completed: 2, total: 4 });
    expect(e.envelope.id).toBeDefined();
  });

  it('FR-04-036: a filled field can be cleared', async () => {
    const { request, mine } = await ready([{ name: 'Maria' }]);
    await service.adoptSignature(request, 'signature', { method: 'draw', image: png });
    await service.fillField(request, mine[0].id, {});
    const { field, progress } = await service.clearField(request, mine[0].id);
    expect(field).toMatchObject({ filled: false, adoptedSignatureId: null });
    expect(progress.canFinish).toBe(false);
  });

  it('AC-04-13: another signer’s field is not found and nothing about it changes', async () => {
    const { e, request } = await ready([
      { name: 'Ana', fields: [{ type: 'text' }] },
      { name: 'Beto', fields: [{ type: 'text' }] },
    ]);
    const beto = e.fields.find((f) => f.recipientId === e.signers[1].id);
    const err = await reasonOf(service.fillField(request, beto?.id ?? '', { value: 'hack' }));
    expect(err.status).toBe(404);
    expect(JSON.stringify(err)).not.toContain(e.signers[1].email);
    expect((await reasonOf(service.clearField(request, beto?.id ?? ''))).status).toBe(404);
    const [row] = await db
      .select()
      .from(fields)
      .where(eq(fields.id, beto?.id ?? ''));
    expect(row.value).toBeNull();
  });

  it('AC-04-12 / BR-04-13: after a correction the next action fails as replaced', async () => {
    const { e, request, mine } = await ready([{ name: 'Maria', fields: [{ type: 'text' }] }]);
    await db.update(recipients).set({ tokenVersion: 2 }).where(eq(recipients.id, e.signers[0].id));
    expect((await reasonOf(service.fillField(request, mine[0].id, { value: 'x' }))).reason).toBe(
      'link.replaced',
    );
  });
});

describe('the signature saved in the profile (FR-04-033)', () => {
  const savedKey = () => `users/${org.member.id}/signatures/guardada.png`;
  const save = async () => {
    objects.set(savedKey(), png);
    await db
      .update(users)
      .set({
        savedSignature: {
          signature: { method: 'draw', font: null, typedText: null, storageKey: savedKey() },
        },
      })
      .where(eq(users.id, org.member.id));
  };
  const sendToMember = (name = org.member.name) =>
    sentEnvelope(db, org, [{ name, email: org.member.email, fields: [{ type: 'signature' }] }]);

  it('a member signing from the app adopts it; the envelope keeps its own copy', async () => {
    await save();
    const e = await sendToMember();
    const start = await identity.startAsMember(
      {
        kind: 'member',
        userId: org.member.id,
        organizationId: org.organizationId,
        role: 'member',
      },
      e.envelope.id,
      {},
    );
    const request = { token: start.token, sessionSecret: start.sessionSecret };
    expect((await reasonOf(service.adoptSaved(request, 'signature'))).reason).toBe(
      'consentRequired',
    );
    await service.consent(request);
    expect((await service.envelope(request)).savedSignatures).toEqual({
      signature: { imageUrl: `https://s3.test/${savedKey()}` },
      initials: null,
    });

    const adopted = await service.adoptSaved(request, 'signature');
    expect(adopted).toMatchObject({ kind: 'signature', method: 'draw' });
    const { field } = await service.fillField(request, e.fields[0].id, {});
    expect(field).toMatchObject({ filled: true, adoptedSignatureId: adopted.id });
    const [row] = await db
      .select()
      .from(adoptedSignatures)
      .where(eq(adoptedSignatures.id, adopted.id));
    expect(row.storageKey).not.toBe(savedKey());
    expect(objects.get(row.storageKey)).toEqual(png);

    // Nothing saved for the other kind.
    await expect(service.adoptSaved(request, 'initials')).rejects.toMatchObject({ status: 404 });
  });

  it('is not offered when the envelope names the member differently', async () => {
    await save();
    const e = await sendToMember('Otra Persona');
    const { token, sessionSecret } = await identity.startAsMember(
      {
        kind: 'member',
        userId: org.member.id,
        organizationId: org.organizationId,
        role: 'member',
      },
      e.envelope.id,
      {},
    );
    const request = { token, sessionSecret };
    await service.consent(request);
    expect((await service.envelope(request)).savedSignatures.signature).toBeNull();
    await expect(service.adoptSaved(request, 'signature')).rejects.toMatchObject({ status: 404 });
  });

  it('a signer who came by the link and a code is never offered it, even with that email', async () => {
    await save();
    const e = await sendToMember();
    const token = e.tokens[org.member.name];
    await identity.sendCode({ token });
    const { code } = notifier.sent.at(-1) as Extract<
      EnvelopeNotification,
      { kind: 'verification_code' }
    >;
    const { sessionSecret } = await identity.verify({ token }, code);
    const request = { token, sessionSecret };
    await service.consent(request);
    expect((await service.envelope(request)).savedSignatures).toEqual({
      signature: null,
      initials: null,
    });
    await expect(service.adoptSaved(request, 'signature')).rejects.toMatchObject({ status: 404 });
  });
});

describe('a signature remembered by email, without an account', () => {
  const email = () => `firmante-${randomUUID()}@cliente.com`;
  /** Verifies with a code (by email, or by SMS with a phone) and consents. */
  const arrive = async (tenant: Tenant, address: string, phone?: string, name = 'Rosa Vargas') => {
    const e = await sentEnvelope(db, tenant, [
      {
        name,
        email: address,
        fields: [{ type: 'signature' }],
        ...(phone ? { phone, verification: 'sms' as const } : {}),
      },
    ]);
    const token = e.tokens[name];
    await identity.sendCode({ token });
    const { code } = notifier.sent.at(-1) as Extract<
      EnvelopeNotification,
      { kind: 'verification_code' }
    >;
    const { sessionSecret } = await identity.verify({ token }, code);
    const request = { token, sessionSecret };
    await service.consent(request);
    return request;
  };
  const savedFor = async (request: Awaited<ReturnType<typeof arrive>>) =>
    (await service.envelope(request)).savedSignatures.signature;

  it('is offered on the next envelope, from any organization, changed and forgotten', async () => {
    const address = email();
    const first = await arrive(org, address);
    expect(await service.envelope(first)).toMatchObject({
      canRemember: true,
      savedSignatures: { signature: null },
    });
    await service.adoptSignature(first, 'signature', {
      method: 'draw',
      image: png,
      remember: true,
    });

    const other = await createTenant(db, 'Otra');
    const second = await arrive(other, address);
    const offered = await savedFor(second);
    expect(offered).not.toBeNull();
    const adopted = await service.adoptSaved(second, 'signature');
    expect(adopted.method).toBe('draw');

    // Changing it replaces the one before; not remembering leaves it alone.
    await service.adoptSignature(second, 'signature', { method: 'upload', image: png });
    expect(await savedFor(second)).toEqual(offered);
    await service.adoptSignature(second, 'signature', {
      method: 'upload',
      image: png,
      remember: true,
    });
    expect(await savedFor(second)).not.toEqual(offered);
    const kept = await db
      .select()
      .from(rememberedSignatures)
      .where(eq(rememberedSignatures.email, address));
    expect(kept).toHaveLength(1);

    await service.forgetSaved(second, 'signature');
    expect(await savedFor(second)).toBeNull();
    expect(objects.has(kept[0].storageKey)).toBe(false);
    // What was already adopted stays with its envelope.
    expect((await service.envelope(first)).signatures.signature).not.toBeNull();
  });

  it('is never shown or changed after an SMS code: the sender chose that phone', async () => {
    const address = email();
    const owner = await arrive(org, address);
    await service.adoptSignature(owner, 'signature', {
      method: 'draw',
      image: png,
      remember: true,
    });
    const offered = await savedFor(owner);

    const bySms = await arrive(org, address, '+50761234567');
    expect(await service.envelope(bySms)).toMatchObject({
      canRemember: false,
      savedSignatures: { signature: null, initials: null },
    });
    await expect(service.adoptSaved(bySms, 'signature')).rejects.toMatchObject({ status: 404 });
    await service.adoptSignature(bySms, 'signature', {
      method: 'upload',
      image: png,
      remember: true,
    });
    await service.forgetSaved(bySms, 'signature');
    expect(await savedFor(owner)).toEqual(offered);
  });

  it('starts over under another name, and the new one takes its place', async () => {
    const address = email();
    const keep = { method: 'draw' as const, image: png, remember: true };
    await service.adoptSignature(await arrive(org, address), 'signature', keep);
    // The same name typed differently is the same person.
    expect(await savedFor(await arrive(org, address, undefined, 'ROSA  Várgas'))).not.toBeNull();

    const other = await arrive(org, address, undefined, 'Pedro Gómez');
    expect(await savedFor(other)).toBeNull();
    await expect(service.adoptSaved(other, 'signature')).rejects.toMatchObject({ status: 404 });
    await service.adoptSignature(other, 'signature', keep);
    expect(await savedFor(other)).not.toBeNull();
    expect(await savedFor(await arrive(org, address))).toBeNull();
  });

  it('is not offered to another email', async () => {
    const request = await arrive(org, email());
    await service.adoptSignature(request, 'signature', {
      method: 'draw',
      image: png,
      remember: true,
    });
    expect(await savedFor(await arrive(org, email()))).toBeNull();
  });
});
