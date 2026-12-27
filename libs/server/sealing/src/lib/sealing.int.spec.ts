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
import { formatVerificationCode } from '@signatrak/shared/domain';
import {
  DatabaseSealingQueue,
  documentKey,
  signatureImageKey,
  type EnvelopeNotification,
  type ServerEnv,
  type StorageService,
} from '@signatrak/server/core';
import { DEFAULT_FIELD_STYLE } from '@signatrak/shared/domain';
import { AuditService } from '@signatrak/server/audit';
import { createSelfIssuedSeal, openWithPdfJs } from '@signatrak/server/pdf';
import { SealKeys } from './seal-keys.provider';
import { SealingService } from './sealing.service';
import { VerificationService } from './verification.service';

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
const notifier = {
  enqueue: async (_tx: unknown, n: readonly EnvelopeNotification[]) => void sent.push(...n),
};
const logoSvg = readFileSync(
  join(__dirname, '../../../../../apps/web/public/logos/signatrak-horizontal-color.svg'),
  'utf8',
);

let env: ServerEnv;
let sealing: SealingService;
let keys: SealKeys;
let org: Tenant;

beforeAll(async () => {
  pkijs.setEngine(
    'node',
    new pkijs.CryptoEngine({ name: 'node', crypto: webcrypto as unknown as Crypto }),
  );
  const pems = await createSelfIssuedSeal();
  env = {
    NODE_ENV: 'test',
    WEB_ORIGIN: 'https://app.test',
    SEAL_CERTIFICATE_PEM: pems.certificatePem,
    SEAL_PRIVATE_KEY_PEM: pems.privateKeyPem.replace(/\n/g, '\\n'), // as a hosting dashboard stores it
  } as ServerEnv;
  keys = new SealKeys(env);
  sealing = new SealingService(db, env, storage, audit, notifier, keys, logoSvg);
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
async function completedEnvelope(options: { documents?: number; livemode?: boolean } = {}) {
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
      livemode: options.livemode ?? true,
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

  it('AC-05-16 / FR-05-057: sender values are printed as dd/mm/aaaa and with es-PA separators', async () => {
    const { envelope, docs } = await completedEnvelope();
    const sender = (key: string, type: 'number' | 'date', y: number, value: string) => ({
      organizationId: org.organizationId,
      envelopeId: envelope.id,
      documentId: docs[0].id,
      filledBy: 'sender' as const,
      recipientId: null,
      key,
      label: key,
      type,
      decimals: type === 'number' ? 2 : null,
      page: 1,
      x: 50,
      y,
      width: 200,
      height: 20,
      value,
      // FRD-09: sealing hands the style to the PDF.
      style: { ...DEFAULT_FIELD_STYLE, font: 'mono' as const },
    });
    await db
      .insert(fields)
      .values([
        sender('salario', 'number', 400, '1200.00'),
        sender('fecha-de-inicio', 'date', 440, '2027-01-15'),
      ]);

    expect((await runFor(envelope.id)).status).toBe('done');
    const [artifact] = await db
      .select()
      .from(completedArtifacts)
      .where(eq(completedArtifacts.envelopeId, envelope.id));
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({
      data: new Uint8Array(objects.get(artifact.sealedPdfStorageKey) as Uint8Array),
    });
    const content = await (await (await task.promise).getPage(1)).getTextContent();
    const text = content.items.map((i) => ('str' in i ? i.str : '')).join(' ');
    await task.destroy();
    expect(text).toContain('1,200.00');
    expect(text).toContain('15/01/2027');
    const pdf = new TextDecoder('latin1').decode(objects.get(artifact.sealedPdfStorageKey));
    expect(pdf).toContain('/Courier');
  });

  it('AC-09-15: an envelope that had failed on a character is sealed now, showing □ for it', async () => {
    const { envelope, docs } = await completedEnvelope();
    await db.insert(fields).values({
      organizationId: org.organizationId,
      envelopeId: envelope.id,
      documentId: docs[0].id,
      filledBy: 'sender',
      recipientId: null,
      key: 'nota',
      label: 'Nota',
      type: 'text',
      page: 1,
      x: 50,
      y: 400,
      width: 200,
      height: 20,
      value: 'Łukasz 😀',
    });
    const job = await jobOf(envelope.id);
    const stopped = { status: 'failed' as const, nextAttemptAt: new Date(0) };
    const setJob = (lastError: string) =>
      db
        .update(sealingJobs)
        .set({ ...stopped, lastError })
        .where(eq(sealingJobs.id, job.id));
    await setJob('document_changed: Contrato');
    expect((await runFor(envelope.id)).status).toBe('failed');

    await setJob('WinAnsi cannot encode "😀" (0x1f600)');
    expect((await runFor(envelope.id)).status).toBe('done');
    const [artifact] = await db
      .select()
      .from(completedArtifacts)
      .where(eq(completedArtifacts.envelopeId, envelope.id));
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({
      data: new Uint8Array(objects.get(artifact.sealedPdfStorageKey) as Uint8Array),
    });
    const { items } = await (await (await task.promise).getPage(1)).getTextContent();
    await task.destroy();
    expect(items.map((i) => ('str' in i ? i.str : '')).join('')).toContain('Łukasz □');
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

describe('test envelopes (FRD-08 D4)', () => {
  it('AC-08-05: every page carries PRUEBA, the test seal signs, and /verificar finds nothing', async () => {
    const { envelope } = await completedEnvelope({ documents: 2, livemode: false });
    expect((await runFor(envelope.id)).status).toBe('done');
    const [artifact] = await db
      .select()
      .from(completedArtifacts)
      .where(eq(completedArtifacts.envelopeId, envelope.id));
    const live = await keys.active();
    const testSeal = await keys.forTestEnvelopes();
    expect(artifact.sealCertificateFingerprint).toBe(testSeal.fingerprint);
    expect(artifact.sealCertificateFingerprint).not.toBe(live.fingerprint);

    for (const key of [artifact.sealedPdfStorageKey, artifact.certificateStorageKey]) {
      const { pdf: doc, close } = await openWithPdfJs(objects.get(key) as Uint8Array);
      try {
        for (let n = 1; n <= doc.numPages; n++) {
          const items = (await (await doc.getPage(n)).getTextContent()).items;
          const text = items.map((i) => ('str' in i ? i.str : '')).join(' ');
          expect(text, `${key} page ${n}`).toContain('PRUEBA — sin validez legal');
        }
      } finally {
        await close();
      }
    }

    const verification = new VerificationService(db, audit);
    expect(await verification.byCode(artifact.verificationCode)).toBeNull();
    expect(await verification.byHash(artifact.finalHash)).toBeNull();
  });
});

describe('verification lookups (FR-06-052..055)', () => {
  const verification = new VerificationService(db, audit);

  async function sealedEnvelope() {
    const made = await completedEnvelope();
    await runFor(made.envelope.id);
    const [artifact] = await db
      .select()
      .from(completedArtifacts)
      .where(eq(completedArtifacts.envelopeId, made.envelope.id));
    return { ...made, artifact };
  }

  it('AC-06-15 / FR-06-053: a code finds the envelope and shows only what is allowed', async () => {
    const { artifact, docs } = await sealedEnvelope();
    const shown = formatVerificationCode(artifact.verificationCode).toLowerCase();
    const result = await verification.byCode(shown);
    expect(result).toMatchObject({
      verificationCode: formatVerificationCode(artifact.verificationCode),
      envelopeTitle: 'Contrato de servicios',
      organizationName: expect.stringContaining('Sellos'),
      documentNames: docs.map((d) => d.name),
      chainIntact: true,
      finalHash: artifact.finalHash,
    });
    // BR-06-06: masked emails, nothing else about the signers.
    expect(result?.signers.map((s) => s.name)).toEqual(['Ana Pérez', 'Luis Gómez']);
    for (const signer of result?.signers ?? []) {
      expect(Object.keys(signer).sort()).toEqual(['email', 'name']);
      expect(signer.email).toMatch(/^[a-z]{2}•••@cliente\.com$/);
    }
  });

  it('AC-06-13: the sealed PDF hash matches; AC-06-14: a re-saved file does not', async () => {
    const { artifact } = await sealedEnvelope();
    const sealed = objects.get(artifact.sealedPdfStorageKey) as Uint8Array;
    const hash = createHash('sha256').update(sealed).digest('hex');
    expect((await verification.byHash(hash.toUpperCase()))?.envelopeTitle).toBe(
      'Contrato de servicios',
    );
    const resaved = await PDFDocument.load(sealed).then((d) => d.save());
    const other = createHash('sha256').update(resaved).digest('hex');
    expect(await verification.byHash(other)).toBeNull();
  });

  it('BR-06-05: a wrong code, a malformed code and a malformed hash all give no match', async () => {
    expect(await verification.byCode('0000-0000-0000')).toBeNull();
    expect(await verification.byCode('no es un código')).toBeNull();
    expect(await verification.byHash('abc')).toBeNull();
  });

  it('FR-06-005: a broken chain still answers, and says the chain is not intact', async () => {
    const { envelope, artifact } = await sealedEnvelope();
    await handle.pool.query('ALTER TABLE audit_events DISABLE TRIGGER audit_events_append_only');
    try {
      await handle.pool.query(
        `UPDATE audit_events SET payload = '{"x":1}'::jsonb WHERE envelope_id = $1 AND type = 'envelope.sent'`,
        [envelope.id],
      );
    } finally {
      await handle.pool.query('ALTER TABLE audit_events ENABLE TRIGGER audit_events_append_only');
    }
    const result = await verification.byCode(artifact.verificationCode);
    expect(result?.chainIntact).toBe(false);
  });
});
