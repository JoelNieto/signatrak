import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  auditEvents,
  documents,
  envelopes,
  fields,
  organizations,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import type { Actor, StorageService } from '@signatrak/server/core';
import { DraftEditorService, type FieldInput } from './draft-editor.service';
import { EnvelopesService } from './envelopes.service';

/** FR-07-041: Twilio is configured, so SMS verification can be chosen. */
const SMS_CONFIGURED = {
  TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_AUTH_TOKEN: 'token',
  TWILIO_FROM: '+15005550006',
};

const handle = connectTestDatabase();
const db: Database = handle.db;
const deletedKeys: string[] = [];
const storage = {
  deleteObjects: async (keys: readonly string[]) => void deletedKeys.push(...keys),
} as unknown as StorageService;

const envelopesService = new EnvelopesService(db);
const editor = new DraftEditorService(db, storage, SMS_CONFIGURED);

let org: Tenant;
let otherOrg: Tenant;
const owner = (): Actor => ({
  kind: 'member',
  userId: org.owner.id,
  organizationId: org.organizationId,
  role: 'owner',
});
const member = (): Actor => ({
  kind: 'member',
  userId: org.member.id,
  organizationId: org.organizationId,
  role: 'member',
});
const otherMember = (): Actor => ({
  kind: 'member',
  userId: org.otherMember.id,
  organizationId: org.organizationId,
  role: 'member',
});
const outsider = (): Actor => ({
  kind: 'member',
  userId: otherOrg.owner.id,
  organizationId: otherOrg.organizationId,
  role: 'owner',
});

const LETTER = { width: 612, height: 792 };

async function addProcessedDocument(envelopeId: string, name: string, order: number, pages = 2) {
  const [doc] = await db
    .insert(documents)
    .values({
      organizationId: org.organizationId,
      envelopeId,
      name,
      order,
      storageKey: `${org.organizationId}/documents/${name}.pdf`,
      pageCount: pages,
      pages: Array.from({ length: pages }, () => LETTER),
      originalHash: 'a'.repeat(64),
      contentHash: 'a'.repeat(64),
      processedAt: new Date(),
    })
    .returning();
  return doc;
}

const signatureAt = (
  documentId: string,
  recipientId: string,
  extra: Partial<FieldInput> = {},
): FieldInput => ({
  documentId,
  recipientId,
  type: 'signature',
  page: 2,
  x: 400,
  y: 700,
  width: 165,
  height: 57,
  ...extra,
});

beforeAll(async () => {
  org = await createTenant(db, 'Acme');
  otherOrg = await createTenant(db, 'Otra');
});
afterAll(() => handle.pool.end());
beforeEach(() => void (deletedKeys.length = 0));

describe('createDraft', () => {
  it('FR-03-001: creates an empty draft; the audit trail starts at send', async () => {
    const draft = await envelopesService.createDraft(member(), { title: '  Contrato  ' });
    expect(draft).toMatchObject({ status: 'draft', title: 'Contrato', senderId: org.member.id });
    expect(await db.select().from(auditEvents).where(eq(auditEvents.envelopeId, draft.id))).toEqual(
      [],
    );
  });

  it('AC-02-09: a new draft starts from the organization defaults; existing drafts keep theirs', async () => {
    const before = await envelopesService.createDraft(member(), { title: 'Antes' });
    await db
      .update(organizations)
      .set({
        settings: { defaultExpiryDays: 15, remindersEnabled: false, reminderIntervalDays: 5 },
      })
      .where(eq(organizations.id, org.organizationId));
    try {
      const after = await envelopesService.createDraft(member(), { title: 'Después' });
      expect(after).toMatchObject({
        expiryDays: 15,
        reminderEnabled: false,
        reminderIntervalDays: 5,
      });
      const [kept] = await db.select().from(envelopes).where(eq(envelopes.id, before.id));
      expect(kept).toMatchObject({
        expiryDays: 30,
        reminderEnabled: true,
        reminderIntervalDays: 3,
      });
    } finally {
      await db
        .update(organizations)
        .set({ settings: {} })
        .where(eq(organizations.id, org.organizationId));
    }
  });
});

describe('access (XR-03, FR-03-063)', () => {
  it('AC-03-14: another organization gets not found', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Privado' });
    await expect(editor.updateEnvelope(outsider(), draft.id, { title: 'x' })).rejects.toMatchObject(
      { status: 404 },
    );
    await expect(editor.deleteDraft(outsider(), draft.id)).rejects.toMatchObject({ status: 404 });
  });

  it('a member cannot see or edit a colleague draft; an owner can edit it', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'De Luis' });
    await expect(
      editor.updateEnvelope(otherMember(), draft.id, { title: 'x' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      editor.updateEnvelope(owner(), draft.id, { title: 'Revisado' }),
    ).resolves.toMatchObject({ title: 'Revisado' });
  });

  it('recipients do not see drafts they are on until sent', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Para Rosa' });
    await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'Rosa',
      email: org.otherMember.email,
    });
    await expect(envelopesService.get(otherMember(), draft.id)).rejects.toMatchObject({
      status: 404,
    });
    await db.update(envelopes).set({ status: 'sent' }).where(eq(envelopes.id, draft.id));
    await expect(envelopesService.get(otherMember(), draft.id)).resolves.toMatchObject({
      id: draft.id,
    });
    // Visible as a recipient, but not theirs to manage.
    await expect(editor.deleteDraft(otherMember(), draft.id)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('BR-03-07: a sent envelope cannot be edited or deleted', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Enviado' });
    await db.update(envelopes).set({ status: 'sent' }).where(eq(envelopes.id, draft.id));
    await expect(editor.updateEnvelope(member(), draft.id, { title: 'x' })).rejects.toMatchObject({
      status: 409,
      reason: 'envelopeNotDraft',
    });
    await expect(editor.deleteDraft(member(), draft.id)).rejects.toMatchObject({ status: 409 });
  });
});

describe('updateEnvelope', () => {
  it('validates message, expiry and reminder settings (FR-03-030..032)', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Ajustes' });
    await expect(
      editor.updateEnvelope(member(), draft.id, { message: 'x'.repeat(1001) }),
    ).rejects.toMatchObject({ reason: 'messageTooLong' });
    await expect(
      editor.updateEnvelope(member(), draft.id, { expiryDays: 121 }),
    ).rejects.toMatchObject({ reason: 'invalidExpiry' });
    await expect(
      editor.updateEnvelope(member(), draft.id, { reminderIntervalDays: 0 }),
    ).rejects.toMatchObject({ reason: 'invalidReminderInterval' });
    const saved = await editor.updateEnvelope(member(), draft.id, {
      subject: '   ',
      message: 'Gracias',
      expiryDays: 15,
      reminderEnabled: false,
    });
    expect(saved).toMatchObject({
      subject: null,
      message: 'Gracias',
      expiryDays: 15,
      reminderEnabled: false,
    });
  });
});

describe('recipients', () => {
  it('BR-03-06: normalizes email and phone; FR-03-021 assigns distinct colours', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Personas' });
    const a = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: ' Carla ',
      email: ' Carla@Cliente.COM ',
      phone: '6123-4567',
      verificationMethod: 'sms',
    });
    expect(a).toMatchObject({
      name: 'Carla',
      email: 'carla@cliente.com',
      phone: '+50761234567',
      colour: 'signer-1',
    });
    const b = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'Beto',
      email: 'beto@cliente.com',
    });
    expect(b.colour).toBe('signer-2');
    const cc = await editor.addRecipient(member(), draft.id, {
      type: 'cc',
      name: 'Archivo',
      email: 'archivo@cliente.com',
    });
    expect(cc.colour).toBeNull();
  });

  it('FR-03-014: SMS verification needs a phone', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'SMS' });
    await expect(
      editor.addRecipient(member(), draft.id, {
        type: 'signer',
        name: 'X',
        email: 'x@y.com',
        verificationMethod: 'sms',
      }),
    ).rejects.toMatchObject({ reason: 'phoneRequiredForSms' });
  });

  it('FR-07-041 / AC-07-13: SMS cannot be chosen without an SMS provider', async () => {
    const noSms = new DraftEditorService(db, storage, {});
    const draft = await envelopesService.createDraft(member(), { title: 'Sin SMS' });
    await expect(
      noSms.addRecipient(member(), draft.id, {
        type: 'signer',
        name: 'X',
        email: 'x@y.com',
        phone: '6123-4567',
        verificationMethod: 'sms',
      }),
    ).rejects.toMatchObject({ reason: 'smsUnavailable' });
  });

  it('BR-03-05: no duplicate Firmante; Firmante + Copia only when confirmed', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Duplicados' });
    await editor.addRecipient(member(), draft.id, { type: 'signer', name: 'A', email: 'a@b.com' });
    await expect(
      editor.addRecipient(member(), draft.id, { type: 'signer', name: 'A2', email: 'A@B.com' }),
    ).rejects.toMatchObject({ reason: 'duplicateSigner' });
    await expect(
      editor.addRecipient(member(), draft.id, { type: 'cc', name: 'A', email: 'a@b.com' }),
    ).rejects.toMatchObject({ reason: 'confirmSignerAndCopy' });
    await expect(
      editor.addRecipient(member(), draft.id, {
        type: 'cc',
        name: 'A',
        email: 'a@b.com',
        confirmSignerAndCopy: true,
      }),
    ).resolves.toMatchObject({ type: 'cc' });
  });

  it('BR-03-01: at most 20 recipients', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Muchos' });
    for (let i = 0; i < 20; i++) {
      await editor.addRecipient(member(), draft.id, {
        type: 'cc',
        name: `P${i}`,
        email: `p${i}@x.com`,
      });
    }
    await expect(
      editor.addRecipient(member(), draft.id, { type: 'cc', name: 'P', email: 'p@x.com' }),
    ).rejects.toMatchObject({ reason: 'tooManyRecipients' });
  });

  it('FR-03-011: "Firmo yo también" adds the sender with their profile', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Yo firmo' });
    const me = await editor.addSelfAsSigner(member(), draft.id);
    expect(me).toMatchObject({ type: 'signer', name: org.member.name, email: org.member.email });
    await expect(editor.addSelfAsSigner(member(), draft.id)).rejects.toMatchObject({
      reason: 'duplicateSigner',
    });
  });

  it('FR-03-013: enabling routing numbers recipients in the order they were added', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Orden' });
    const a = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'A',
      email: 'a@x.com',
    });
    const b = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'B',
      email: 'b@x.com',
    });
    expect([a.routingOrder, b.routingOrder]).toEqual([1, 1]);
    await editor.setRoutingEnabled(member(), draft.id, true);
    const list = await envelopesService.recipientsFor(org.organizationId, [draft.id]);
    expect(list.map((r) => [r.name, r.routingOrder])).toEqual([
      ['A', 1],
      ['B', 2],
    ]);
    const c = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'C',
      email: 'c@x.com',
    });
    expect(c.routingOrder).toBe(3);
  });

  it('FR-03-015: turning a signer into Copia removes their fields', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'A copia' });
    const doc = await addProcessedDocument(draft.id, 'a-copia', 1);
    const s = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'S',
      email: 's@x.com',
    });
    await editor.upsertFields(member(), draft.id, [signatureAt(doc.id, s.id)]);
    const updated = await editor.updateRecipient(member(), s.id, { type: 'cc' });
    expect(updated).toMatchObject({ type: 'cc', colour: null });
    expect(await db.select().from(fields).where(eq(fields.recipientId, s.id))).toHaveLength(0);
  });

  it('XR-03: recipients of another organization are not found', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Ajeno' });
    const r = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'R',
      email: 'r@x.com',
    });
    await expect(editor.removeRecipient(outsider(), r.id)).rejects.toMatchObject({ status: 404 });
    await expect(
      editor.updateRecipient(outsider(), 'no-es-uuid', { name: 'x' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('documents (FR-03-006)', () => {
  it('reorders, renames and removes documents; removing one removes its fields', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Docs' });
    const d1 = await addProcessedDocument(draft.id, 'uno', 1);
    const d2 = await addProcessedDocument(draft.id, 'dos', 2);
    const d3 = await addProcessedDocument(draft.id, 'tres', 3);

    const reordered = await editor.reorderDocuments(member(), draft.id, [d3.id, d1.id, d2.id]);
    expect(reordered.map((d) => d.name)).toEqual(['tres', 'uno', 'dos']);
    await expect(editor.reorderDocuments(member(), draft.id, [d1.id, d2.id])).rejects.toMatchObject(
      { reason: 'documentOrderMismatch' },
    );

    await expect(editor.renameDocument(member(), d1.id, '  Anexo A ')).resolves.toMatchObject({
      name: 'Anexo A',
    });

    const s = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'S',
      email: 's@x.com',
    });
    await editor.upsertFields(member(), draft.id, [signatureAt(d3.id, s.id)]);
    await editor.removeDocument(member(), d3.id);
    expect(deletedKeys).toEqual([d3.storageKey]);
    expect(await db.select().from(fields).where(eq(fields.envelopeId, draft.id))).toHaveLength(0);
    const rest = await envelopesService.documentsFor(org.organizationId, [draft.id]);
    expect(rest.map((d) => [d.name, d.order])).toEqual([
      ['Anexo A', 1],
      ['dos', 2],
    ]);
  });
});

describe('fields (FR-03-020..025)', () => {
  it('creates and updates fields in one batch, in PDF points', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Campos' });
    const doc = await addProcessedDocument(draft.id, 'campos', 1);
    const s = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'S',
      email: 's@x.com',
    });

    const [sig, name] = await editor.upsertFields(member(), draft.id, [
      signatureAt(doc.id, s.id),
      {
        documentId: doc.id,
        recipientId: s.id,
        type: 'name',
        page: 1,
        x: 10,
        y: 10,
        width: 150,
        height: 20,
        required: false,
      },
    ]);
    expect(sig).toMatchObject({ type: 'signature', page: 2, x: 400, y: 700 });
    expect(name.required).toBe(true); // FR-03-024

    const [moved] = await editor.upsertFields(member(), draft.id, [
      signatureAt(doc.id, s.id, { id: sig.id, x: 50 }),
    ]);
    expect(moved).toMatchObject({ id: sig.id, x: 50 });
    expect(await db.select().from(fields).where(eq(fields.envelopeId, draft.id))).toHaveLength(2);

    expect(await editor.deleteFields(member(), draft.id, [name.id, 'basura'])).toBe(1);
  });

  it('rejects fields off the page, too small, for Copia, or with ids from elsewhere', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Malos' });
    const doc = await addProcessedDocument(draft.id, 'malos', 1);
    const s = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name: 'S',
      email: 's@x.com',
    });
    const cc = await editor.addRecipient(member(), draft.id, {
      type: 'cc',
      name: 'C',
      email: 'c@x.com',
    });

    await expect(
      editor.upsertFields(member(), draft.id, [signatureAt(doc.id, s.id, { x: 500 })]),
    ).rejects.toMatchObject({
      reason: 'invalidField',
      params: { index: 0, issues: ['outsidePage'] },
    });
    await expect(
      editor.upsertFields(member(), draft.id, [signatureAt(doc.id, s.id, { width: 20 })]),
    ).rejects.toMatchObject({ reason: 'invalidField' });
    await expect(
      editor.upsertFields(member(), draft.id, [signatureAt(doc.id, cc.id)]),
    ).rejects.toMatchObject({ reason: 'fieldForCopy' });

    // A field id from another envelope must not be hijacked.
    const otherDraft = await envelopesService.createDraft(member(), { title: 'Otro' });
    const otherDoc = await addProcessedDocument(otherDraft.id, 'otro', 1);
    const os = await editor.addRecipient(member(), otherDraft.id, {
      type: 'signer',
      name: 'O',
      email: 'o@x.com',
    });
    const [foreign] = await editor.upsertFields(member(), otherDraft.id, [
      signatureAt(otherDoc.id, os.id),
    ]);
    await expect(
      editor.upsertFields(member(), draft.id, [signatureAt(doc.id, s.id, { id: foreign.id })]),
    ).rejects.toMatchObject({ reason: 'unknownField' });
    await expect(
      editor.upsertFields(member(), draft.id, [signatureAt(otherDoc.id, s.id)]),
    ).rejects.toMatchObject({ reason: 'unknownDocument' });
  });
});

describe('deleteDraft (FR-03-057)', () => {
  it('deletes the draft with its documents and files', async () => {
    const draft = await envelopesService.createDraft(member(), { title: 'Borrar' });
    const doc = await addProcessedDocument(draft.id, 'borrar', 1);
    await editor.deleteDraft(member(), draft.id);
    expect(deletedKeys).toEqual([doc.storageKey]);
    expect(await db.select().from(envelopes).where(eq(envelopes.id, draft.id))).toHaveLength(0);
  });
});
