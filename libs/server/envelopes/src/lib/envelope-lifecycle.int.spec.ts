import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import {
  consents,
  adoptedSignatures,
  auditEvents,
  documents,
  envelopes,
  fields,
  recipients,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  hashSigningToken,
  SigningLinks,
  type Actor,
  type EnvelopeNotification,
  type Notifier,
  type StorageService,
} from '@signatrak/server/core';
import { AuditService, verifyAuditChain, type ChainedEvent } from '@signatrak/server/audit';
import { DraftEditorService } from './draft-editor.service';
import { EnvelopeLifecycleService } from './envelope-lifecycle.service';
import { EnvelopesService } from './envelopes.service';

/** FR-07-041: Twilio is configured, so SMS verification can be chosen. */
const SMS_CONFIGURED = {
  TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_AUTH_TOKEN: 'token',
  TWILIO_FROM: '+15005550006',
};

const handle = connectTestDatabase();
const db: Database = handle.db;

const sent: EnvelopeNotification[] = [];
const notifier = {
  enqueue: async (_tx: unknown, n: readonly EnvelopeNotification[]) => void sent.push(...n),
} as Notifier;
const copies: [string, string][] = [];
const deleted: string[] = [];
const storage = {
  copyObject: async (from: string, to: string) => void copies.push([from, to]),
  deleteObjects: async (keys: readonly string[]) => void deleted.push(...keys),
} as unknown as StorageService;
const links = new SigningLinks({
  SIGNING_TOKEN_SECRET: 's'.repeat(32),
  WEB_ORIGIN: 'https://app.test',
});

const audit = new AuditService(db);
const envelopesService = new EnvelopesService(db);
const editor = new DraftEditorService(db, storage, SMS_CONFIGURED);
const lifecycle = new EnvelopeLifecycleService(db, audit, notifier, links, storage);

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
beforeEach(() => {
  sent.length = 0;
  copies.length = 0;
});

interface SignerSpec {
  name: string;
  order?: number;
  signature?: boolean;
}

/** A draft with one processed document and the given signers, each with a Firma field by default. */
async function readyDraft(signers: SignerSpec[], opts: { routing?: boolean; cc?: boolean } = {}) {
  const draft = await envelopesService.createDraft(member(), { title: 'Contrato de servicios' });
  const [doc] = await db
    .insert(documents)
    .values({
      organizationId: org.organizationId,
      envelopeId: draft.id,
      name: 'contrato',
      order: 1,
      storageKey: `${org.organizationId}/documents/${draft.id}.pdf`,
      pageCount: 1,
      pages: [{ width: 612, height: 792 }],
      originalHash: 'b'.repeat(64),
      contentHash: 'c'.repeat(64),
      processedAt: new Date(),
    })
    .returning();
  if (opts.routing) await editor.setRoutingEnabled(member(), draft.id, true);
  const people = [];
  for (const s of signers) {
    const r = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: s.name,
      email: `${s.name.toLowerCase()}@cliente.com`,
      routingOrder: s.order,
    });
    if (s.signature !== false) {
      await editor.upsertFields(member(), draft.id, [
        {
          documentId: doc.id,
          recipientId: r.id,
          type: 'signature',
          page: 1,
          x: 50,
          y: 600,
          width: 165,
          height: 57,
        },
      ]);
    }
    people.push(r);
  }
  if (opts.cc) {
    await editor.addRecipient(member(), draft.id, {
      type: 'cc',
      name: 'Archivo',
      email: 'archivo@cliente.com',
    });
  }
  return { draft, doc, people };
}

const trail = (envelopeId: string) =>
  db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.envelopeId, envelopeId))
    .orderBy(asc(auditEvents.seq));

const recipientRow = async (id: string) =>
  (await db.select().from(recipients).where(eq(recipients.id, id)))[0];

describe('send (FR-03-040..042)', () => {
  it('AC-03-03: blocks sending while a signer has no Firma field', async () => {
    const { draft, people } = await readyDraft([
      { name: 'Ana' },
      { name: 'Beto', signature: false },
    ]);
    await expect(lifecycle.send(member(), draft.id, 'key-ac-03-03')).rejects.toMatchObject({
      reason: 'cannotSend',
      params: { issues: [{ code: 'missingSignature', recipientId: people[1].id, nombre: 'Beto' }] },
    });
    expect(sent).toHaveLength(0);
  });

  it('FR-03-041: locks the draft, records hashes, issues links and audits the send', async () => {
    const { draft, doc, people } = await readyDraft([{ name: 'Ana' }, { name: 'Beto' }], {
      cc: true,
    });
    const { envelope, notified } = await lifecycle.send(member(), draft.id, 'key-fr-03-041');

    expect(envelope).toMatchObject({ status: 'sent', sendIdempotencyKey: 'key-fr-03-041' });
    expect(envelope.expiresAt?.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    expect(notified).toBe(2);
    const [stored] = await db.select().from(documents).where(eq(documents.id, doc.id));
    expect(stored.hashAtSend).toBe(doc.contentHash);

    // One link per signer, stored only as a hash; Copia gets nothing yet (FR-03-015).
    expect(sent.map((n) => [n.kind, n.to.email])).toEqual([
      ['signing_request', 'ana@cliente.com'],
      ['signing_request', 'beto@cliente.com'],
    ]);
    const ana = await recipientRow(people[0].id);
    const url = (sent[0] as { signingUrl: string }).signingUrl;
    expect(ana.status).toBe('sent');
    expect(ana.accessTokenHash).toBe(hashSigningToken(url.split('/firmar/')[1]));
    expect(sent[0]).toMatchObject({ subject: 'Por favor firme: Contrato de servicios' });

    const events = await trail(draft.id);
    expect(events.map((e) => e.type)).toEqual([
      'envelope.created',
      'envelope.sent',
      'recipient.notified',
      'recipient.notified',
    ]);
    expect(verifyAuditChain(events as unknown as ChainedEvent[])).toEqual({ valid: true });

    // BR-03-07: nothing is editable after send.
    await expect(editor.upsertFields(member(), draft.id, [])).rejects.toMatchObject({
      status: 409,
    });
  });

  it('AC-03-04: a double click sends exactly once', async () => {
    const { draft } = await readyDraft([{ name: 'Ana' }]);
    const results = await Promise.all([
      lifecycle.send(member(), draft.id, 'double-click-key'),
      lifecycle.send(member(), draft.id, 'double-click-key'),
    ]);
    expect(results.map((r) => r.notified).sort()).toEqual([0, 1]);
    expect(sent).toHaveLength(1);
    expect((await trail(draft.id)).filter((e) => e.type === 'envelope.sent')).toHaveLength(1);
    // A different key after the send is a conflict, not a second send.
    await expect(lifecycle.send(member(), draft.id, 'another-key-123')).rejects.toMatchObject({
      status: 409,
    });
  });

  it('AC-03-05/06: with routing on, only the first group is notified', async () => {
    const { draft, people } = await readyDraft(
      [
        { name: 'Ana', order: 1 },
        { name: 'Beto', order: 1 },
        { name: 'Carla', order: 2 },
      ],
      { routing: true },
    );
    await lifecycle.send(member(), draft.id, 'routing-key-1');
    expect(sent.map((n) => n.to.email)).toEqual(['ana@cliente.com', 'beto@cliente.com']);
    expect((await recipientRow(people[2].id)).status).toBe('pending');
  });

  it('AC-03-14: another organization cannot send it', async () => {
    const { draft } = await readyDraft([{ name: 'Ana' }]);
    await expect(lifecycle.send(outsider(), draft.id, 'outsider-key')).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('remind (FR-03-052)', () => {
  it('AC-03-10: at most once per hour per recipient', async () => {
    const { draft, people } = await readyDraft([{ name: 'Ana' }]);
    await lifecycle.send(member(), draft.id, 'remind-key-1');
    sent.length = 0;
    const t0 = new Date();
    await lifecycle.remind(member(), people[0].id, t0);
    expect(sent).toMatchObject([{ kind: 'reminder', to: { email: 'ana@cliente.com' } }]);
    // The reminder carries the same link as the original request.
    await expect(
      lifecycle.remind(member(), people[0].id, new Date(t0.getTime() + 20 * 60_000)),
    ).rejects.toMatchObject({
      reason: 'remindTooSoon',
      params: { nombre: 'Ana' },
    });
    await expect(
      lifecycle.remind(member(), people[0].id, new Date(t0.getTime() + 61 * 60_000)),
    ).resolves.toBeDefined();
  });

  it('BR-03-09: not before the recipient’s turn, and not on drafts', async () => {
    const { draft, people } = await readyDraft(
      [
        { name: 'Ana', order: 1 },
        { name: 'Beto', order: 2 },
      ],
      { routing: true },
    );
    await expect(lifecycle.remind(member(), people[0].id)).rejects.toMatchObject({ status: 409 });
    await lifecycle.send(member(), draft.id, 'remind-key-2');
    await expect(lifecycle.remind(member(), people[1].id)).rejects.toMatchObject({
      reason: 'notRecipientsTurn',
    });
  });
});

describe('correctRecipient (FR-03-053)', () => {
  it('BR-09-11: a corrected name must print in the signer’s Nombre fields', async () => {
    const { draft, people } = await readyDraft([{ name: 'Beto' }, { name: 'Carla' }]);
    const [first] = await db.select().from(fields).where(eq(fields.envelopeId, draft.id));
    const { id: _id, ...copy } = first;
    await db.insert(fields).values({ ...copy, recipientId: people[0].id, type: 'name' });
    await lifecycle.send(member(), draft.id, 'correct-key-0');

    await expect(
      lifecycle.correctRecipient(member(), people[0].id, { name: 'Beto 😀' }),
    ).rejects.toMatchObject({ reason: 'nameUnprintable', params: { caracteres: '😀' } });
    const fixed = await lifecycle.correctRecipient(member(), people[0].id, { name: 'Łukasz' });
    expect(fixed.name).toBe('Łukasz');
    // Carla has no Nombre field, so her name is not printed on the pages.
    const other = await lifecycle.correctRecipient(member(), people[1].id, { name: 'Carla 李' });
    expect(other.name).toBe('Carla 李');
  });

  it('AC-03-08: revokes the old link, sends a new one and audits both values', async () => {
    const { draft, people } = await readyDraft([{ name: 'Beto' }]);
    await lifecycle.send(member(), draft.id, 'correct-key-1');
    const oldHash = (await recipientRow(people[0].id)).accessTokenHash;
    await db
      .update(recipients)
      .set({ status: 'viewed', viewedAt: new Date() })
      .where(eq(recipients.id, people[0].id));
    await db.update(envelopes).set({ status: 'viewed' }).where(eq(envelopes.id, draft.id));
    sent.length = 0;

    const fixed = await lifecycle.correctRecipient(member(), people[0].id, {
      email: 'Beto.Real@Cliente.com',
    });
    expect(fixed).toMatchObject({
      email: 'beto.real@cliente.com',
      status: 'sent',
      tokenVersion: 2,
      viewedAt: null,
    });
    expect(fixed.accessTokenHash).not.toBe(oldHash);
    expect(sent.map((n) => [n.kind, n.to.email])).toEqual([
      ['signing_request', 'beto.real@cliente.com'],
      ['recipient_corrected_old_address', 'beto@cliente.com'],
    ]);
    const corrected = (await trail(draft.id)).find((e) => e.type === 'recipient.corrected');
    expect(corrected?.payload).toMatchObject({
      before: { email: 'beto@cliente.com' },
      after: { email: 'beto.real@cliente.com' },
    });
    // Nobody has viewed the new link yet, so the envelope is back to Enviado.
    expect((await db.select().from(envelopes).where(eq(envelopes.id, draft.id)))[0].status).toBe(
      'sent',
    );
  });

  it("BR-04-13: whoever gets the new link starts over; the other signer's work stays", async () => {
    const { draft, people } = await readyDraft([{ name: 'Ana' }, { name: 'Beto' }]);
    await lifecycle.send(member(), draft.id, 'correct-key-progress');
    const scope = { organizationId: org.organizationId, envelopeId: draft.id };
    for (const p of people) {
      await db
        .insert(consents)
        .values({ ...scope, recipientId: p.id, textVersion: 'v1', acceptedAt: new Date() });
      const [adopted] = await db
        .insert(adoptedSignatures)
        .values({
          ...scope,
          recipientId: p.id,
          kind: 'signature',
          method: 'draw',
          storageKey: `firma-${p.id}`,
        })
        .returning();
      await db
        .update(fields)
        .set({ adoptedSignatureId: adopted.id, filledAt: new Date() })
        .where(eq(fields.recipientId, p.id));
    }
    const workOf = async (id: string) => ({
      consents: (await db.select().from(consents).where(eq(consents.recipientId, id))).length,
      adopted: (
        await db.select().from(adoptedSignatures).where(eq(adoptedSignatures.recipientId, id))
      ).length,
      filled: (await db.select().from(fields).where(eq(fields.recipientId, id))).filter(
        (f) => f.filledAt || f.adoptedSignatureId,
      ).length,
    });
    const before = await workOf(people[0].id);
    expect(before.filled).toBeGreaterThan(0);
    deleted.length = 0;

    await lifecycle.correctRecipient(member(), people[1].id, { name: 'Carla' });
    expect(await workOf(people[1].id)).toEqual({ consents: 0, adopted: 0, filled: 0 });
    expect(deleted).toEqual([`firma-${people[1].id}`]);
    expect(await workOf(people[0].id)).toEqual(before);
  });

  it('AC-03-09: a signed recipient cannot be corrected', async () => {
    const { draft, people } = await readyDraft([{ name: 'Ana' }, { name: 'Beto' }]);
    await lifecycle.send(member(), draft.id, 'correct-key-2');
    await db
      .update(recipients)
      .set({ status: 'signed', signedAt: new Date() })
      .where(eq(recipients.id, people[0].id));
    await expect(
      lifecycle.correctRecipient(member(), people[0].id, { name: 'Otra' }),
    ).rejects.toMatchObject({
      reason: 'recipientNotCorrectable',
    });
  });
});

describe('extendExpiry (FR-03-054)', () => {
  it('moves the expiry later, within 120 days, and audits it', async () => {
    const { draft } = await readyDraft([{ name: 'Ana' }]);
    const { envelope } = await lifecycle.send(member(), draft.id, 'extend-key-1');
    const now = envelope.sentAt as Date;
    const later = new Date(now.getTime() + 60 * 86_400_000).toISOString().slice(0, 10);
    const extended = await lifecycle.extendExpiry(member(), draft.id, later, now);
    expect(extended.expiresAt?.getTime()).toBeGreaterThan(envelope.expiresAt?.getTime() ?? 0);
    await expect(
      lifecycle.extendExpiry(member(), draft.id, '2020-01-01', now),
    ).rejects.toMatchObject({ reason: 'expiryNotLater' });
    await expect(
      lifecycle.extendExpiry(member(), draft.id, '2099-01-01', now),
    ).rejects.toMatchObject({ reason: 'expiryTooFar' });
    await expect(lifecycle.extendExpiry(member(), draft.id, 'mañana', now)).rejects.toMatchObject({
      reason: 'invalidDate',
    });
    expect((await trail(draft.id)).map((e) => e.type)).toContain('envelope.expiry_extended');
  });
});

describe('void (FR-03-055)', () => {
  it('AC-03-11: links stop working and notified recipients get the reason', async () => {
    const { draft, people } = await readyDraft(
      [
        { name: 'Ana', order: 1 },
        { name: 'Beto', order: 2 },
      ],
      { routing: true },
    );
    await lifecycle.send(member(), draft.id, 'void-key-1');
    sent.length = 0;
    await expect(lifecycle.void(member(), draft.id, 'no')).rejects.toMatchObject({
      reason: 'invalidVoidReason',
    });

    const voided = await lifecycle.void(member(), draft.id, 'Cambio de precio');
    expect(voided).toMatchObject({ status: 'voided', voidReason: 'Cambio de precio' });
    expect((await recipientRow(people[0].id)).accessTokenHash).toBeNull();
    // Only Ana had been notified.
    expect(sent).toMatchObject([
      { kind: 'voided', reason: 'Cambio de precio', to: { email: 'ana@cliente.com' } },
    ]);
    expect((await trail(draft.id)).at(-1)).toMatchObject({
      type: 'envelope.voided',
      payload: { reason: 'Cambio de precio' },
    });
    await expect(lifecycle.void(member(), draft.id, 'Otra vez')).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe('duplicate (FR-03-056)', () => {
  it('copies documents, recipients and fields into a fresh draft', async () => {
    const { draft, doc } = await readyDraft([{ name: 'Ana' }, { name: 'Beto' }], { cc: true });
    await lifecycle.send(member(), draft.id, 'dup-key-1');
    const copy = await lifecycle.duplicate(member(), draft.id);

    expect(copy).toMatchObject({
      status: 'draft',
      title: 'Contrato de servicios',
      sendIdempotencyKey: null,
    });
    const [docs, people, placed] = await Promise.all([
      envelopesService.documentsFor(org.organizationId, [copy.id]),
      envelopesService.recipientsFor(org.organizationId, [copy.id]),
      db.select().from(fields).where(eq(fields.envelopeId, copy.id)),
    ]);
    expect(docs).toHaveLength(1);
    expect(docs[0].storageKey).not.toBe(doc.storageKey);
    expect(copies).toEqual([[doc.storageKey, docs[0].storageKey]]);
    expect(people.map((r) => [r.name, r.status, r.accessTokenHash])).toEqual([
      ['Ana', 'pending', null],
      ['Beto', 'pending', null],
      ['Archivo', 'pending', null],
    ]);
    expect(placed).toHaveLength(2);
    expect(placed.every((f) => people.some((r) => r.id === f.recipientId))).toBe(true);
    // The copy is a valid draft that can be sent again.
    await expect(lifecycle.send(member(), copy.id, 'dup-key-2')).resolves.toMatchObject({
      notified: 2,
    });
  });
});

describe('signableBy (FR-03-064)', () => {
  const owner = (): Actor => ({
    kind: 'member',
    userId: org.owner.id,
    organizationId: org.organizationId,
    role: 'owner',
  });

  it('is true only for a member signer whose turn has started, in their own organization', async () => {
    const { draft, doc } = await readyDraft([{ name: 'Ana', order: 1 }], { routing: true });
    const mine = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: org.owner.name,
      email: org.owner.email,
      routingOrder: 2,
    });
    await editor.upsertFields(member(), draft.id, [
      {
        documentId: doc.id,
        recipientId: mine.id,
        type: 'signature',
        page: 1,
        x: 50,
        y: 500,
        width: 165,
        height: 57,
      },
    ]);
    expect(await envelopesService.signableBy(owner(), [draft.id])).toEqual(new Set());

    await lifecycle.send(member(), draft.id, 'signable-key-1');
    // Turn 2 has not started yet.
    expect(await envelopesService.signableBy(owner(), [draft.id])).toEqual(new Set());

    await db.update(recipients).set({ status: 'sent' }).where(eq(recipients.id, mine.id));
    expect(await envelopesService.signableBy(owner(), [draft.id])).toEqual(new Set([draft.id]));
    // The sender is not a signer; other tenants and API clients never sign.
    expect(await envelopesService.signableBy(member(), [draft.id])).toEqual(new Set());
    expect(await envelopesService.signableBy(outsider(), [draft.id])).toEqual(new Set());
    expect(
      await envelopesService.signableBy(
        { kind: 'api', apiKeyId: 'k', organizationId: org.organizationId, scopes: [] },
        [draft.id],
      ),
    ).toEqual(new Set());

    await db.update(recipients).set({ status: 'signed' }).where(eq(recipients.id, mine.id));
    expect(await envelopesService.signableBy(owner(), [draft.id])).toEqual(new Set());
  });
});
