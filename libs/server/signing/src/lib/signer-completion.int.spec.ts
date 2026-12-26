import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { createCanvas } from '@napi-rs/canvas';
import { Client } from 'pg';
import {
  auditEvents,
  completedArtifacts,
  documents,
  ENVELOPE_UPDATED_CHANNEL,
  envelopes,
  fields,
  recipients,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import type { EnvelopeNotification, StorageService } from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { formatSigningDate } from '@signatrak/shared/domain';
import {
  env,
  links,
  memoryStorage,
  recordingNotifier,
  recordingRouting,
  recordingSealing,
  sentEnvelope,
  type SentEnvelope,
  type SignerSpec,
} from '../testing/fixtures';
import { SignerAccess, type SignerRequest } from './signer-access';
import { SignerIdentityService } from './signer-identity.service';
import { RememberedSignatures } from './remembered-signatures';
import { SignerDocumentService } from './signer-document.service';
import { SignerCompletionService } from './signer-completion.service';

/** FR-02-030: only presigned logo URLs are needed here. */
const fakeLogoStorage = {
  presignDownload: async (key: string) => `https://storage.test/${key}`,
} as unknown as StorageService;
const handle = connectTestDatabase();
const db: Database = handle.db;
const notifier = recordingNotifier();
const { storage, objects } = memoryStorage();
const { routing, notified } = recordingRouting(db);
const { sealing, queued } = recordingSealing();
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
const documentsService = new SignerDocumentService(
  db,
  access,
  audit,
  storage,
  new RememberedSignatures(db, storage),
);
const completion = new SignerCompletionService(
  db,
  access,
  audit,
  storage,
  notifier,
  routing,
  sealing,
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
  notified.length = 0;
  queued.length = 0;
});

/** Stores the document's bytes so its hash matches the hash at send (BR-04-07). */
async function withStoredDocument(e: SentEnvelope) {
  const bytes = new TextEncoder().encode(`%PDF-1.7 ${e.envelope.id}`);
  objects.set(e.document.storageKey, bytes);
  await db
    .update(documents)
    .set({ hashAtSend: createHash('sha256').update(bytes).digest('hex') })
    .where(eq(documents.id, e.document.id));
  return e;
}

async function verify(token: string): Promise<SignerRequest> {
  await identity.sendCode({ token });
  const code = (
    notifier.sent.at(-1) as Extract<EnvelopeNotification, { kind: 'verification_code' }>
  ).code;
  const { sessionSecret } = await identity.verify({ token }, code);
  return { token, sessionSecret, ip: '200.1.2.3', userAgent: 'Prueba/1.0' };
}

/** Verifies, consents, adopts a signature and completes every required field. */
async function completeFields(e: SentEnvelope, name: string): Promise<SignerRequest> {
  const request = await verify(e.tokens[name]);
  await documentsService.consent(request);
  await documentsService.adoptSignature(request, 'signature', { method: 'draw', image: png });
  const signer = e.signers.find((s) => s.name === name);
  for (const f of e.fields.filter((x) => x.recipientId === signer?.id)) {
    if (f.type === 'signature') await documentsService.fillField(request, f.id, {});
    if (f.type === 'text' && f.required)
      await documentsService.fillField(request, f.id, { value: 'x' });
    if (f.type === 'checkbox' && f.required)
      await documentsService.fillField(request, f.id, { value: 'true' });
  }
  return request;
}

const events = (envelopeId: string, type: string) =>
  db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.envelopeId, envelopeId), eq(auditEvents.type, type)));
const envelopeOf = async (id: string) =>
  (await db.select().from(envelopes).where(eq(envelopes.id, id)))[0];

async function reasonOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { reason?: string; status?: number };
  }
  throw new Error('expected a rejection');
}

const two = (opts: Partial<SignerSpec> = {}): SignerSpec[] => [
  { name: 'Ana', ...opts },
  { name: 'Beto', ...opts },
];

describe('finish (FR-04-040..042)', () => {
  it('AC-04-06: refused while a required field is empty', async () => {
    const e = await withStoredDocument(
      await sentEnvelope(db, org, [
        { name: 'Ana', fields: [{ type: 'signature' }, { type: 'text' }] },
      ]),
    );
    const request = await verify(e.tokens['Ana']);
    await documentsService.consent(request);
    const err = await reasonOf(completion.finish(request));
    expect(err.reason).toBe('fieldsIncomplete');
    expect(await events(e.envelope.id, 'recipient.signed')).toHaveLength(0);
  });

  it('AC-04-08: a double tap signs once; Nombre and Fecha de firma are filled', async () => {
    const e = await withStoredDocument(
      await sentEnvelope(db, org, [
        { name: 'Ana', fields: [{ type: 'signature' }, { type: 'name' }, { type: 'date_signed' }] },
        { name: 'Beto' },
      ]),
    );
    const request = await completeFields(e, 'Ana');
    const now = new Date();
    const [first, second] = await Promise.all([
      completion.finish(request, now),
      completion.finish(request, now),
    ]);
    expect(first).toEqual({ envelopeCompleted: false, sealed: false });
    expect(second).toEqual(first);
    expect(await completion.finish(request, now)).toEqual(first);

    expect(await events(e.envelope.id, 'recipient.signed')).toHaveLength(1);
    const ana = e.signers[0];
    const filled = await db.select().from(fields).where(eq(fields.recipientId, ana.id));
    expect(filled.find((f) => f.type === 'name')?.value).toBe('Ana');
    expect(filled.find((f) => f.type === 'date_signed')?.value).toBe(formatSigningDate(now));
    const [row] = await db.select().from(recipients).where(eq(recipients.id, ana.id));
    expect(row.status).toBe('signed');
    expect(notifier.sent.filter((n) => n.kind === 'recipient_signed')).toEqual([
      expect.objectContaining({
        signerName: 'Ana',
        to: expect.objectContaining({ email: org.owner.email }),
      }),
    ]);
  });

  it('AC-04-09: with routing, the next group is notified when the first finishes', async () => {
    const e = await withStoredDocument(
      await sentEnvelope(
        db,
        org,
        [
          { name: 'Ana', order: 1 },
          { name: 'Beto', order: 2, status: 'pending' },
        ],
        { routing: true },
      ),
    );
    const result = await completion.finish(await completeFields(e, 'Ana'));
    expect(result.envelopeCompleted).toBe(false);
    expect(notified).toEqual(['Beto']);
    const [beto] = await db.select().from(recipients).where(eq(recipients.id, e.signers[1].id));
    expect(beto.status).toBe('sent');
  });

  it('AC-04-10: the last signer completes the envelope and hands it to sealing', async () => {
    const e = await withStoredDocument(await sentEnvelope(db, org, two()));
    await completion.finish(await completeFields(e, 'Ana'));
    expect(queued).toHaveLength(0);
    const result = await completion.finish(await completeFields(e, 'Beto'));
    expect(result).toEqual({ envelopeCompleted: true, sealed: false });
    const done = await envelopeOf(e.envelope.id);
    expect(done.status).toBe('completed');
    expect(done.completedAt).not.toBeNull();
    expect(await events(e.envelope.id, 'envelope.completed')).toHaveLength(1);
    expect(queued).toEqual([e.envelope.id]);
  });

  it('two signers finishing at the same time still complete the envelope', async () => {
    const e = await withStoredDocument(await sentEnvelope(db, org, two()));
    const [ana, beto] = [await completeFields(e, 'Ana'), await completeFields(e, 'Beto')];
    await Promise.all([completion.finish(ana), completion.finish(beto)]);
    expect((await envelopeOf(e.envelope.id)).status).toBe('completed');
    expect(await events(e.envelope.id, 'envelope.completed')).toHaveLength(1);
  });

  it('AC-04-14: a document that changed since send blocks signing', async () => {
    const e = await withStoredDocument(await sentEnvelope(db, org, [{ name: 'Ana' }]));
    const request = await completeFields(e, 'Ana');
    objects.set(e.document.storageKey, new TextEncoder().encode('%PDF-1.7 alterado'));
    expect((await reasonOf(completion.finish(request))).reason).toBe('documentChanged');
    expect(await events(e.envelope.id, 'recipient.signed')).toHaveLength(0);
  });

  it('BR-04-05: after finishing, field changes are refused as already signed', async () => {
    const e = await withStoredDocument(await sentEnvelope(db, org, two()));
    const request = await completeFields(e, 'Ana');
    await completion.finish(request);
    const own = e.fields.find((f) => f.recipientId === e.signers[0].id);
    expect((await reasonOf(documentsService.clearField(request, own?.id ?? ''))).reason).toBe(
      'link.signed',
    );
  });
});

describe('decline (FR-04-043, BR-04-10)', () => {
  it('AC-04-11: declines for everyone, tells the sender and notified recipients, and links say so', async () => {
    const e = await withStoredDocument(
      await sentEnvelope(db, org, [
        { name: 'Ana', fields: [{ type: 'text' }] },
        { name: 'Beto' },
        { name: 'Caro', status: 'pending' },
      ]),
    );
    const request = await verify(e.tokens['Ana']);
    await documentsService.consent(request);
    const text = e.fields.find((f) => f.recipientId === e.signers[0].id);
    await documentsService.fillField(request, text?.id ?? '', { value: 'borrador' });

    expect((await reasonOf(completion.decline(request, 'no'))).reason).toBe('invalidDeclineReason');
    await completion.decline(request, '  El monto es incorrecto ');

    expect((await envelopeOf(e.envelope.id)).status).toBe('declined');
    const [declined] = await events(e.envelope.id, 'recipient.declined');
    expect(declined.payload).toMatchObject({ reason: 'El monto es incorrecto' });
    expect(declined).toMatchObject({ ip: '200.1.2.3' });
    const [field] = await db
      .select()
      .from(fields)
      .where(eq(fields.id, text?.id ?? ''));
    expect(field).toMatchObject({ value: null, filledAt: null });

    const notices = notifier.sent.filter((n) => n.kind === 'recipient_declined');
    expect(notices.map((n) => [n.to.email, 'audience' in n ? n.audience : null])).toEqual([
      [org.owner.email, 'sender'],
      [e.signers[1].email, 'recipient'],
    ]);
    expect(await identity.summary({ token: e.tokens['Beto'] })).toMatchObject({
      state: 'unavailable',
      problem: 'declined',
    });
  });
});

describe('download (FR-04-044)', () => {
  it('is refused until sealed, then works through the link with a new code', async () => {
    const e = await withStoredDocument(await sentEnvelope(db, org, [{ name: 'Ana' }]));
    const request = await completeFields(e, 'Ana');
    await completion.finish(request);
    expect((await reasonOf(completion.downloadUrl(request))).reason).toBe('link.signed');
    expect(await identity.summary({ token: request.token })).toMatchObject({
      problem: 'signed',
      params: { sealed: false },
    });

    await db.insert(completedArtifacts).values({
      organizationId: org.organizationId,
      envelopeId: e.envelope.id,
      sealedPdfStorageKey: `${org.organizationId}/sealed/${e.envelope.id}.pdf`,
      certificateStorageKey: `${org.organizationId}/sealed/${e.envelope.id}-cert.pdf`,
      finalHash: 'f'.repeat(64),
      certificateHash: 'c'.repeat(64),
      verificationCode: `V-${e.envelope.id}`,
      sealCertificateFingerprint: 'a'.repeat(64),
      sealedAt: new Date(),
    });
    expect(await identity.summary({ token: request.token })).toMatchObject({
      params: { sealed: true },
    });
    // Decision on download: a new code each time.
    await identity.sendCode({ token: request.token }, new Date(Date.now() + 61_000));
    const code = (
      notifier.sent.at(-1) as Extract<EnvelopeNotification, { kind: 'verification_code' }>
    ).code;
    const again = await identity.verify(
      { token: request.token },
      code,
      new Date(Date.now() + 62_000),
    );
    const url = await completion.downloadUrl(
      { token: request.token, sessionSecret: again.sessionSecret },
      new Date(Date.now() + 63_000),
    );
    expect(url).toContain(encodeURIComponent('Contrato de servicios (firmado).pdf'));
    expect(await completion.finish(request)).toEqual({ envelopeCompleted: true, sealed: true });
  });
});

describe('live status (FR-03-051)', () => {
  it('signer events reach listeners of envelope_updated once committed', async () => {
    const listener = new Client({ connectionString: process.env['TEST_DATABASE_URL'] });
    await listener.connect();
    const heard: string[] = [];
    listener.on('notification', (m) => heard.push(m.payload ?? ''));
    await listener.query(`LISTEN ${ENVELOPE_UPDATED_CHANNEL}`);
    try {
      const e = await withStoredDocument(await sentEnvelope(db, org, [{ name: 'Ana' }]));
      await completion.finish(await completeFields(e, 'Ana'));
      await new Promise((r) => setTimeout(r, 100));
      const mine = heard.filter((p) => p.includes(e.envelope.id));
      // viewed, field.signed, signed + completed
      expect(mine.length).toBeGreaterThanOrEqual(3);
      expect(JSON.parse(mine[0])).toEqual({
        organizationId: org.organizationId,
        envelopeId: e.envelope.id,
      });
    } finally {
      await listener.end();
    }
  });
});
