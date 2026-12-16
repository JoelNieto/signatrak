import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, asc, eq } from 'drizzle-orm';
import { auditEvents, documents, envelopes, recipients, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  SigningLinks,
  type Actor,
  type EnvelopeNotification,
  type Notifier,
  type StorageService,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { endOfPanamaDay } from '@signatrak/shared/domain';
import { DraftEditorService } from './draft-editor.service';
import { EnvelopeJobsService } from './envelope-jobs.service';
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
const deleted: string[] = [];
const storage = {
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
const jobs = new EnvelopeJobsService(db, audit, notifier, links, storage);

let org: Tenant;
const member = (): Actor => ({
  kind: 'member',
  userId: org.member.id,
  organizationId: org.organizationId,
  role: 'member',
});
const DAY = 86_400_000;

beforeAll(async () => {
  org = await createTenant(db, 'Jobs');
});
afterAll(() => handle.pool.end());
beforeEach(() => {
  sent.length = 0;
  deleted.length = 0;
});

/** A sent envelope with signers A (order 1) and B (order 2 when routing). */
async function sentEnvelope(opts: { routing?: boolean; reminders?: boolean } = {}) {
  const draft = await envelopesService.createDraft(member(), { title: 'Vence' });
  const [doc] = await db
    .insert(documents)
    .values({
      organizationId: org.organizationId,
      envelopeId: draft.id,
      name: 'v',
      order: 1,
      storageKey: `${org.organizationId}/documents/${draft.id}.pdf`,
      pageCount: 1,
      pages: [{ width: 612, height: 792 }],
      originalHash: 'a'.repeat(64),
      contentHash: 'a'.repeat(64),
      processedAt: new Date(),
    })
    .returning();
  if (opts.routing) await editor.setRoutingEnabled(member(), draft.id, true);
  if (opts.reminders === false)
    await editor.updateEnvelope(member(), draft.id, { reminderEnabled: false });
  const people = [];
  for (const name of ['Ana', 'Beto']) {
    const r = await editor.addRecipient(member(), draft.id, {
      type: 'signer',
      name,
      email: `${name}@x.com`,
    });
    await editor.upsertFields(member(), draft.id, [
      {
        documentId: doc.id,
        recipientId: r.id,
        type: 'signature',
        page: 1,
        x: 10,
        y: 10,
        width: 165,
        height: 57,
      },
    ]);
    people.push(r);
  }
  const { envelope } = await lifecycle.send(member(), draft.id, `jobs-${draft.id}`);
  sent.length = 0;
  return { envelope, people };
}

const types = async (id: string) =>
  (
    await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.envelopeId, id))
      .orderBy(asc(auditEvents.seq))
  ).map((e) => e.type);

describe('expireDue (BR-03-10)', () => {
  it('AC-03-12: expires after 23:59 Panama on the expiry date and notifies sender and pending signers', async () => {
    const { envelope, people } = await sentEnvelope();
    const expiresAt = endOfPanamaDay('2026-12-20');
    await db.update(envelopes).set({ expiresAt }).where(eq(envelopes.id, envelope.id));
    await db
      .update(recipients)
      .set({ status: 'signed', signedAt: new Date() })
      .where(eq(recipients.id, people[0].id));

    await jobs.expireDue(new Date(expiresAt.getTime() - 1000)); // 23:59:59 Panama: not yet
    expect((await envelopesService.get(member(), envelope.id)).status).toBe('sent');

    await jobs.expireDue(new Date(expiresAt.getTime() + 1));
    expect((await envelopesService.get(member(), envelope.id)).status).toBe('expired');
    expect(
      sent.filter((n) => n.envelopeId === envelope.id).map((n) => [n.kind, n.to.email]),
    ).toEqual([
      ['expired', org.member.email],
      ['expired', 'beto@x.com'],
    ]);
    expect((await types(envelope.id)).at(-1)).toBe('envelope.expired');

    // Running again changes nothing.
    sent.length = 0;
    await jobs.expireDue(new Date(expiresAt.getTime() + DAY));
    expect(sent.filter((n) => n.envelopeId === envelope.id)).toEqual([]);
  });
});

describe('warnExpiringSoon', () => {
  it('warns once, 2 days before expiry', async () => {
    const { envelope } = await sentEnvelope();
    const expiresAt = envelope.expiresAt as Date;
    await jobs.warnExpiringSoon(new Date(expiresAt.getTime() - 3 * DAY));
    expect(sent.filter((n) => n.envelopeId === envelope.id)).toEqual([]);

    await jobs.warnExpiringSoon(new Date(expiresAt.getTime() - DAY));
    await jobs.warnExpiringSoon(new Date(expiresAt.getTime() - DAY / 2));
    const mine = sent.filter((n) => n.envelopeId === envelope.id);
    expect(mine.map((n) => n.kind)).toEqual(['expiring_soon', 'expiring_soon', 'expiring_soon']);
    expect((await types(envelope.id)).filter((t) => t === 'envelope.expiring_soon')).toHaveLength(
      1,
    );
  });
});

describe('sendAutomaticReminders (FR-03-032, BR-03-09)', () => {
  it('reminds active signers every interval, not those waiting for their turn', async () => {
    const { envelope, people } = await sentEnvelope({ routing: true });
    const sentAt = envelope.sentAt as Date;

    await jobs.sendAutomaticReminders(new Date(sentAt.getTime() + 2 * DAY));
    expect(sent.filter((n) => n.envelopeId === envelope.id)).toEqual([]);

    await jobs.sendAutomaticReminders(new Date(sentAt.getTime() + 3 * DAY + 1000));
    const first = sent.filter((n) => n.envelopeId === envelope.id);
    expect(first.map((n) => [n.kind, n.to.email])).toEqual([['reminder', 'ana@x.com']]);
    const [ana] = await db.select().from(recipients).where(eq(recipients.id, people[0].id));
    expect(ana.lastReminderAt).not.toBeNull();

    sent.length = 0;
    await jobs.sendAutomaticReminders(new Date(sentAt.getTime() + 4 * DAY));
    expect(sent.filter((n) => n.envelopeId === envelope.id)).toEqual([]);
    await jobs.sendAutomaticReminders(new Date(sentAt.getTime() + 6 * DAY + 2000));
    expect(sent.filter((n) => n.envelopeId === envelope.id)).toHaveLength(1);
  });

  it('respects reminders turned off', async () => {
    const { envelope } = await sentEnvelope({ reminders: false });
    await jobs.sendAutomaticReminders(new Date((envelope.sentAt as Date).getTime() + 10 * DAY));
    expect(sent.filter((n) => n.envelopeId === envelope.id)).toEqual([]);
  });
});

describe('deleteStaleDrafts (BR-03-12)', () => {
  it('deletes drafts untouched for 90 days, with their files', async () => {
    const fresh = await envelopesService.createDraft(member(), { title: 'Reciente' });
    const stale = await envelopesService.createDraft(member(), { title: 'Viejo' });
    await db.insert(documents).values({
      organizationId: org.organizationId,
      envelopeId: stale.id,
      name: 'viejo',
      order: 1,
      storageKey: `${org.organizationId}/documents/viejo-${stale.id}.pdf`,
    });
    const now = new Date();
    await db
      .update(envelopes)
      .set({ updatedAt: new Date(now.getTime() - 91 * DAY) })
      .where(eq(envelopes.id, stale.id));

    await jobs.deleteStaleDrafts(now);
    const left = await db
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(and(eq(envelopes.organizationId, org.organizationId), eq(envelopes.status, 'draft')));
    expect(left.map((e) => e.id)).toContain(fresh.id);
    expect(left.map((e) => e.id)).not.toContain(stale.id);
    expect(deleted).toContain(`${org.organizationId}/documents/viejo-${stale.id}.pdf`);
  });
});

describe('deleteOldTestEnvelopes (BR-08-06)', () => {
  it('BR-08-06: deletes sent test envelopes after 30 days with their trail and files, never live ones', async () => {
    const test = await sentEnvelope();
    const live = await sentEnvelope();
    const young = await sentEnvelope();
    const old = new Date(Date.now() - 31 * DAY);
    await db
      .update(envelopes)
      .set({ livemode: false, createdAt: old })
      .where(eq(envelopes.id, test.envelope.id));
    await db.update(envelopes).set({ createdAt: old }).where(eq(envelopes.id, live.envelope.id));
    await db.update(envelopes).set({ livemode: false }).where(eq(envelopes.id, young.envelope.id));
    expect(await types(test.envelope.id)).not.toEqual([]);

    await jobs.deleteOldTestEnvelopes(new Date());

    const left = await db
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(eq(envelopes.organizationId, org.organizationId));
    const ids = left.map((e) => e.id);
    expect(ids).not.toContain(test.envelope.id);
    expect(ids).toContain(live.envelope.id);
    expect(ids).toContain(young.envelope.id);
    expect(await types(test.envelope.id)).toEqual([]);
    expect(await types(live.envelope.id)).not.toEqual([]);
    expect(deleted).toContain(`${org.organizationId}/documents/${test.envelope.id}.pdf`);
    expect(deleted).toContain(`${org.organizationId}/sealed/${test.envelope.id}/sobre-sellado.pdf`);
  });

  it('FR-06-002: a live trail stays append-only', async () => {
    const live = await sentEnvelope();
    await db
      .update(envelopes)
      .set({ createdAt: new Date(Date.now() - 400 * DAY) })
      .where(eq(envelopes.id, live.envelope.id));
    await expect(
      db.delete(auditEvents).where(eq(auditEvents.envelopeId, live.envelope.id)),
    ).rejects.toThrow();
  });
});
