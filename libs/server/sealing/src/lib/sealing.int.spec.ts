import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import * as pkijs from 'pkijs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  adoptedSignatures,
  completedArtifacts,
  consents,
  documents,
  envelopes,
  fields,
  recipients,
  sealingJobs,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  DatabaseSealingQueue,
  documentKey,
  signatureImageKey,
  type EnvelopeNotification,
  type ServerEnv,
  type StorageService,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { createSelfIssuedSeal } from '@signatrak/server/pdf';
import { SealKeys } from './seal-keys.provider';
import { SealingService } from './sealing.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const audit = new AuditService(db);
const queue = new DatabaseSealingQueue(db);
const objects = new Map<string, Uint8Array>();
let failPuts = false;
const storage = {
  exists: async (key: string) => objects.has(key),
  getObject: async (key: string) => objects.get(key) ?? null,
  putObject: async (key: string, bytes: Uint8Array) => {
    if (failPuts) throw new Error('storage unavailable');
    objects.set(key, bytes);
  },
  presignDownload: async (key: string, name?: string) =>
    `https://s3.test/${key}?name=${encodeURIComponent(name ?? '')}`,
} as unknown as StorageService;
const sent: EnvelopeNotification[] = [];
const notifier = { send: async (n: readonly EnvelopeNotification[]) => void sent.push(...n) };
const logoSvg = readFileSync(
  join(__dirname, '../../../../../apps/web/public/logos/signatrak-horizontal-color.svg'),
  'utf8',
);

let env: ServerEnv;
let sealing: SealingService;
let org: Tenant;

beforeAll(async () => {
  pkijs.setEngine(
    'node',
    new pkijs.CryptoEngine({ name: 'node', crypto: webcrypto as unknown as Crypto }),
  );
  const keys = await createSelfIssuedSeal();
  env = {
    NODE_ENV: 'test',
    WEB_ORIGIN: 'https://app.test',
    SEAL_CERTIFICATE_PEM: keys.certificatePem,
    SEAL_PRIVATE_KEY_PEM: keys.privateKeyPem.replace(/\n/g, '\\n'), // as a hosting dashboard stores it
  } as ServerEnv;
  sealing = new SealingService(db, env, storage, audit, notifier, new SealKeys(env), logoSvg);
  org = await createTenant(db, 'Sellos');
});
afterAll(() => handle.pool.end());

async function pdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([612, 792]).drawText('Contrato de servicios', { x: 50, y: 720, size: 18, font });
  return doc.save();
}

async function signaturePng(): Promise<Uint8Array> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(300, 100);
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(10, 80);
  ctx.lineTo(290, 20);
  ctx.stroke();
  return canvas.encode('png');
}

/** A completed envelope with one document, two signers (Firma, Casilla, Texto) and its audit chain. */
async function completedEnvelope(options: { documents?: number } = {}) {
  const now = new Date();
  const [envelope] = await db
    .insert(envelopes)
    .values({
      organizationId: org.organizationId,
      senderId: org.owner.id,
      title: 'Contrato de servicios',
      status: 'completed',
      sentAt: new Date(now.getTime() - 3_600_000),
      completedAt: now,
    })
    .returning();
  const docs = [];
  for (let i = 0; i < (options.documents ?? 1); i++) {
    const bytes = await pdf();
    const hash = createHash('sha256').update(bytes).digest('hex');
    const [doc] = await db
      .insert(documents)
      .values({
        organizationId: org.organizationId,
        envelopeId: envelope.id,
        name: `contrato-${i + 1}.pdf`,
        order: i + 1,
        storageKey: '',
        pageCount: 1,
        pages: [{ width: 612, height: 792 }],
        contentHash: hash,
        hashAtSend: hash,
        processedAt: now,
      })
      .returning();
    objects.set(documentKey(org.organizationId, doc.id), bytes);
    docs.push(doc);
  }
  await audit.record(db, {
    organizationId: org.organizationId,
    envelopeId: envelope.id,
    type: 'envelope.sent',
    actor: { kind: 'member', userId: org.owner.id, name: org.owner.name },
  });
  const people = [];
  for (const name of ['Ana Pérez', 'Luis Gómez']) {
    const [r] = await db
      .insert(recipients)
      .values({
        organizationId: org.organizationId,
        envelopeId: envelope.id,
        type: 'signer',
        name,
        email: `${name.split(' ')[0].toLowerCase()}-${envelope.id.slice(0, 8)}@cliente.com`,
        status: 'signed',
        sentAt: envelope.sentAt,
        viewedAt: now,
        signedAt: now,
      })
      .returning();
    const [sig] = await db
      .insert(adoptedSignatures)
      .values({
        organizationId: org.organizationId,
        envelopeId: envelope.id,
        recipientId: r.id,
        kind: 'signature',
        method: 'draw',
        storageKey: '',
      })
      .returning();
    objects.set(signatureImageKey(org.organizationId, envelope.id, sig.id), await signaturePng());
    await db.insert(consents).values({
      organizationId: org.organizationId,
      envelopeId: envelope.id,
      recipientId: r.id,
      textVersion: '1',
      ip: '200.1.2.3',
    });
    await db.insert(fields).values(
      [
        { type: 'signature' as const, y: 100, adoptedSignatureId: sig.id, value: null },
        { type: 'checkbox' as const, y: 200, adoptedSignatureId: null, value: 'true' },
        { type: 'text' as const, y: 240, adoptedSignatureId: null, value: 'Gerente' },
      ].map((f) => ({
        organizationId: org.organizationId,
        envelopeId: envelope.id,
        documentId: docs[0].id,
        recipientId: r.id,
        type: f.type,
        page: 1,
        x: name === 'Ana Pérez' ? 50 : 320,
        y: f.y,
        width: f.type === 'checkbox' ? 14 : 165,
        height: f.type === 'checkbox' ? 14 : 40,
        value: f.value,
        adoptedSignatureId: f.adoptedSignatureId,
        filledAt: now,
      })),
    );
    await audit.record(db, {
      organizationId: org.organizationId,
      envelopeId: envelope.id,
      type: 'recipient.signed',
      actor: { kind: 'signer', recipientId: r.id, name, email: r.email },
      ip: '200.1.2.3',
      userAgent: 'Mozilla/5.0 (Android)',
      payload: { recipientId: r.id },
    });
    people.push(r);
  }
  await audit.record(db, {
    organizationId: org.organizationId,
    envelopeId: envelope.id,
    type: 'envelope.completed',
    actor: { kind: 'system' },
  });
  await queue.enqueue({ organizationId: org.organizationId, envelopeId: envelope.id });
  return { envelope, docs, people };
}

async function eventsOf(envelopeId: string, type: string) {
  return (await audit.list(org.organizationId, envelopeId)).filter((e) => e.type === type);
}

async function jobOf(envelopeId: string) {
  const [job] = await db.select().from(sealingJobs).where(eq(sealingJobs.envelopeId, envelopeId));
  return job;
}

/**
 * Runs the scheduler until this envelope's job has been tried (other files' jobs may be due too).
 * A second ahead by default: PostgreSQL stores microseconds and Date milliseconds, so a job
 * enqueued in the same millisecond would otherwise not be due yet.
 */
async function runFor(envelopeId: string, now = new Date(Date.now() + 1000)) {
  for (let i = 0; i < 5; i++) {
    await sealing.runDue(now, 20);
    const job = await jobOf(envelopeId);
    if (job.status !== 'pending' || job.nextAttemptAt > now) return job;
  }
  return jobOf(envelopeId);
}

describe('sealing job (FRD-06)', () => {
  it('AC-06-04: seals documents in order plus the certificate, once, and stores the final hash', async () => {
    const { envelope, docs } = await completedEnvelope({ documents: 2 });
    sent.length = 0;

    expect((await runFor(envelope.id)).status).toBe('done');

    const [artifact] = await db
      .select()
      .from(completedArtifacts)
      .where(eq(completedArtifacts.envelopeId, envelope.id));
    const sealed = objects.get(artifact.sealedPdfStorageKey);
    expect(sealed).toBeDefined();
    expect(
      createHash('sha256')
        .update(sealed as Uint8Array)
        .digest('hex'),
    ).toBe(artifact.finalHash);
    expect(artifact.verificationCode).toMatch(/^[0-9A-Z]{12}$/);

    const out = await PDFDocument.load(sealed as Uint8Array);
    expect(out.getPageCount()).toBeGreaterThanOrEqual(3); // 2 documents + certificate
    const sealedEvents = await eventsOf(envelope.id, 'envelope.sealed');
    expect(sealedEvents).toHaveLength(1);
    expect(sealedEvents[0].payload).toMatchObject({ finalHash: artifact.finalHash });
    expect(await audit.verify(org.organizationId, envelope.id)).toEqual({ valid: true });

    const stored = await db.select().from(documents).where(eq(documents.envelopeId, envelope.id));
    expect(stored.every((d) => /^[0-9a-f]{64}$/.test(d.completedSha256 ?? ''))).toBe(true);
    expect(docs).toHaveLength(2);

    // FR-06-043: the completed copy goes to the sender and every recipient.
    const copies = sent.filter(
      (n) => n.kind === 'envelope_completed' && n.envelopeId === envelope.id,
    );
    expect(copies.map((n) => (n as { audience: string }).audience).sort()).toEqual([
      'recipient',
      'recipient',
      'sender',
    ]);
  });

  it('AC-06-10: a second job or run for the same envelope seals nothing again', async () => {
    const { envelope } = await completedEnvelope();
    await queue.enqueue({ organizationId: org.organizationId, envelopeId: envelope.id });
    await runFor(envelope.id);
    await db
      .update(sealingJobs)
      .set({ status: 'pending', nextAttemptAt: new Date(0) })
      .where(eq(sealingJobs.envelopeId, envelope.id));
    await runFor(envelope.id);
    expect(await eventsOf(envelope.id, 'envelope.sealed')).toHaveLength(1);
    expect((await jobOf(envelope.id)).status).toBe('done');
  });

  it('AC-06-08 / BR-06-01: a changed document stops sealing for good and alerts', async () => {
    const { envelope, docs } = await completedEnvelope();
    objects.set(
      documentKey(org.organizationId, docs[0].id),
      await pdf().then((b) => b.slice(0, -10)),
    );
    const errors = vi.spyOn(
      (sealing as unknown as { logger: { error: () => void } }).logger,
      'error',
    );

    const job = await runFor(envelope.id);
    expect(job.status).toBe('failed');
    expect(job.attempts).toBe(1);
    expect((await eventsOf(envelope.id, 'envelope.seal_failed'))[0].payload).toMatchObject({
      reason: 'document_changed',
    });
    expect(errors.mock.calls.some(([m]) => String(m).includes('[ALERT] sealing-failed'))).toBe(
      true,
    );
  });

  it('AC-06-09: storage down retries on the backoff schedule and alerts on the 3rd failure', async () => {
    const { envelope } = await completedEnvelope();
    const errors = vi.spyOn(
      (sealing as unknown as { logger: { error: () => void } }).logger,
      'error',
    );
    failPuts = true;
    try {
      let now = new Date(Date.now() + 1000); // see runFor
      let job = await runFor(envelope.id, now);
      expect(job).toMatchObject({ status: 'pending', attempts: 1 });
      expect(job.nextAttemptAt.getTime() - now.getTime()).toBe(60_000);
      for (let i = 0; i < 2; i++) {
        now = new Date(job.nextAttemptAt.getTime() + 1);
        job = await runFor(envelope.id, now);
      }
      expect(job).toMatchObject({ status: 'pending', attempts: 3 });
      expect(job.nextAttemptAt.getTime() - now.getTime()).toBe(15 * 60_000);
      expect(await eventsOf(envelope.id, 'envelope.seal_failed')).toHaveLength(3);
      expect(
        errors.mock.calls.filter(([m]) => String(m).includes(`envelope=${envelope.id}`)),
      ).toHaveLength(1);
    } finally {
      failPuts = false;
    }
    const job = await runFor(envelope.id, new Date(Date.now() + 3_600_000));
    expect(job.status).toBe('done');
  });
});
