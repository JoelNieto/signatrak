import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  SigningLinks,
  StorageService,
  type Actor,
  type EnvelopeNotification,
  type ServerEnv,
} from '@signatrak/server/core';
import {
  auditEvents,
  completedArtifacts,
  emailSuppressions,
  envelopes,
  inAppNotifications,
  notifications,
  organizations,
  recipients,
  users,
  type Database,
  type EnvelopeRow,
  type RecipientRow,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import { PermanentDeliveryError, type EmailTransport, type OutgoingEmail } from './email-transport';
import { AuditService } from '@signatrak/server/audit';
import { fitsOneSmsSegment } from '@signatrak/shared/domain';
import { DeliveryTracker } from './delivery-tracker';
import { InAppNotificationsService } from './in-app-notifications.service';
import { NotificationDispatcher } from './notification-dispatcher';
import { NOTIFICATIONS_QUEUE, NotificationQueue } from './notification-queue';
import { QueuedNotifier } from './queued-notifier';
import { LogSmsTransport } from './sms-transport';

const handle = connectTestDatabase();
const db: Database = handle.db;
const env = {
  DATABASE_URL: process.env['TEST_DATABASE_URL'] ?? '',
  NOTIFICATIONS_KEY: Buffer.alloc(32, 3).toString('base64'),
  WEB_ORIGIN: 'https://app.signatrak.test',
  EMAIL_FROM_NOTIFICATIONS: 'notificaciones@signatrak.test',
  SIGNING_TOKEN_SECRET: 's'.repeat(32),
} as ServerEnv;
const links = new SigningLinks(env);
const queue = new NotificationQueue(env);
const notifier = new QueuedNotifier(queue, env);

/** A transport that records, or fails the way a test asks it to. */
class FakeTransport implements EmailTransport {
  sent: OutgoingEmail[] = [];
  failWith: Error | null = null;
  async send(email: OutgoingEmail) {
    if (this.failWith) throw this.failWith;
    this.sent.push(email);
    return { providerMessageId: `msg-${this.sent.length}-${Math.random()}` };
  }
}
const mail = new FakeTransport();
const sms = new LogSmsTransport(false);
const objects = new Map<string, Uint8Array>();
const storage = {
  getObject: async (key: string) => objects.get(key) ?? null,
} as unknown as StorageService;
const signatrakLogo = async () => ({ png: tinyPng(320, 64), width: 320, height: 64 });
const tracker = new DeliveryTracker(db, new AuditService(db), notifier);
const dispatcher = new NotificationDispatcher(
  db,
  env,
  storage,
  links,
  mail,
  sms,
  signatrakLogo,
  tracker,
);

let t: Tenant;
beforeAll(async () => {
  await queue.start();
  t = await createTenant(db, 'Notaría Central');
});
afterAll(async () => {
  await queue.onApplicationShutdown();
  await handle.pool.end();
});
beforeEach(() => {
  mail.sent = [];
  mail.failWith = null;
  sms.sent.length = 0;
});

/** A PNG header is all the dispatcher reads for size (FR-07-011). */
function tinyPng(width: number, height: number): Uint8Array {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

async function sentEnvelope(
  email = 'luis@cliente.pa',
): Promise<{ envelope: EnvelopeRow; signer: RecipientRow }> {
  const [envelope] = await db
    .insert(envelopes)
    .values({
      organizationId: t.organizationId,
      senderId: t.owner.id,
      title: 'Contrato de arriendo',
      status: 'sent',
      expiresAt: new Date('2027-01-15T04:59:00Z'),
    })
    .returning();
  const [signer] = await db
    .insert(recipients)
    .values({
      organizationId: t.organizationId,
      envelopeId: envelope.id,
      type: 'signer',
      name: 'Luis Gómez',
      email,
      status: 'sent',
    })
    .returning();
  return { envelope, signer };
}

function request(envelope: EnvelopeRow, signer: RecipientRow): EnvelopeNotification {
  return {
    kind: 'signing_request',
    envelopeId: envelope.id,
    envelopeTitle: envelope.title,
    subject: 'Por favor firme: Contrato de arriendo',
    message: '<b>Gracias</b>',
    senderName: t.owner.name,
    to: { recipientId: signer.id, name: signer.name, email: signer.email, phone: null },
    signingUrl: links.linkFor(signer.id, signer.tokenVersion).url,
    expiresAt: envelope.expiresAt,
  };
}

async function rowsFor(envelopeId: string) {
  return db.select().from(notifications).where(eq(notifications.envelopeId, envelopeId));
}

async function queuedFor(envelopeId: string): Promise<string> {
  const row = (await rowsFor(envelopeId)).find((r) => r.status === 'queued');
  if (!row) throw new Error('no queued notification');
  return row.id;
}

async function jobsFor(notificationId: string): Promise<number> {
  const { rows } = await handle.pool.query(
    `select count(*)::int as n from pgboss.job where name = $1 and data->>'notificationId' = $2`,
    [NOTIFICATIONS_QUEUE, notificationId],
  );
  return rows[0].n as number;
}

async function queueOne(n: EnvelopeNotification): Promise<string> {
  await db.transaction((tx) => notifier.enqueue(tx, [n]));
  return queuedFor(n.envelopeId);
}

describe('QueuedNotifier (FR-07-001)', () => {
  it('AC-07-01: a row and a pg-boss job in the same transaction, the payload encrypted', async () => {
    const { envelope, signer } = await sentEnvelope();
    const id = await queueOne(request(envelope, signer));
    const [row] = await rowsFor(envelope.id);
    expect(row).toMatchObject({
      organizationId: t.organizationId,
      recipientId: signer.id,
      kind: 'signing_request',
      channel: 'email',
      toAddress: 'luis@cliente.pa',
      status: 'queued',
    });
    // BR-07-01: neither the link nor the message is readable in the table.
    expect(row.payloadEncrypted?.toString('latin1')).not.toContain('/firmar/');
    expect(await jobsFor(id)).toBe(1);
  });

  it('AC-07-02: a rolled-back change leaves no row and no job', async () => {
    const { envelope, signer } = await sentEnvelope();
    await expect(
      db.transaction(async (tx) => {
        await notifier.enqueue(tx, [request(envelope, signer)]);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await rowsFor(envelope.id)).toEqual([]);
    const { rows } = await handle.pool.query(
      `select count(*)::int as n from pgboss.job j where name = $1
         and not exists (select 1 from notifications n where n.id::text = j.data->>'notificationId')`,
      [NOTIFICATIONS_QUEUE],
    );
    expect(rows[0].n).toBe(0);
  });
});

describe('NotificationDispatcher (FR-07-002)', () => {
  it('sends a branded signing request once, from the sender, then wipes the payload', async () => {
    const { envelope, signer } = await sentEnvelope();
    const id = await queueOne(request(envelope, signer));

    expect(await dispatcher.deliver(id)).toBe('sent');
    expect(mail.sent).toHaveLength(1);
    const email = mail.sent[0];
    expect(email).toMatchObject({
      from: '"Ana Dueña vía SignaTrak" <notificaciones@signatrak.test>',
      replyTo: t.owner.email,
      to: 'luis@cliente.pa',
      subject: 'Por favor firme: Contrato de arriendo',
      idempotencyKey: `notification-${id}`,
    });
    expect(email.html).toContain('&lt;b&gt;Gracias&lt;/b&gt;');
    expect(email.text).toContain(links.linkFor(signer.id, signer.tokenVersion).url);
    expect(email.text).toContain('Puede firmar hasta el 14 de enero de 2027, 23:59.');

    const [row] = await rowsFor(envelope.id);
    expect(row).toMatchObject({ status: 'sent', attempts: 1, payloadEncrypted: null });
    expect(row.providerMessageId).toMatch(/^msg-1-/);
    expect(row.sentAt).toBeInstanceOf(Date);

    // FR-07-005: the same job again sends nothing.
    expect(await dispatcher.deliver(id)).toBe('skipped');
    expect(mail.sent).toHaveLength(1);
  });

  it('AC-07-04: the organization logo and colour reach signer emails, not member emails', async () => {
    const [org] = await db
      .update(organizations)
      .set({ brandColour: '#1F4E79', logoStorageKey: `logos/${t.organizationId}.png` })
      .where(eq(organizations.id, t.organizationId))
      .returning();
    objects.set(`logos/${org.id}.png`, tinyPng(800, 400));
    try {
      const { envelope, signer } = await sentEnvelope();
      await dispatcher.deliver(await queueOne(request(envelope, signer)));
      const toSigner = mail.sent[0];
      expect(toSigner.html).toContain('background:#1F4E79');
      expect(toSigner.html).toContain('src="cid:organization-logo"');
      expect(toSigner.html).toContain('width="160" height="80"');
      expect(toSigner.attachments).toEqual([
        expect.objectContaining({ contentId: 'organization-logo', contentType: 'image/png' }),
      ]);

      await db.transaction((tx) =>
        notifier.enqueue(tx, [
          {
            kind: 'recipient_signed',
            envelopeId: envelope.id,
            envelopeTitle: envelope.title,
            signerName: 'Luis Gómez',
            to: { name: t.owner.name, email: t.owner.email },
          },
        ]),
      );
      await dispatcher.deliver(await queuedFor(envelope.id));
      const toMember = mail.sent[1];
      expect(toMember.from).toBe('SignaTrak <notificaciones@signatrak.test>');
      expect(toMember.replyTo).toBeUndefined();
      expect(toMember.html).not.toContain('#1F4E79');
      expect(toMember.html).toContain('src="cid:signatrak-logo"');
    } finally {
      await db
        .update(organizations)
        .set({ brandColour: null, logoStorageKey: null })
        .where(eq(organizations.id, t.organizationId));
    }
  });

  it('AC-07-09: a request whose link was revoked before sending is dropped (BR-07-04)', async () => {
    const { envelope, signer } = await sentEnvelope();
    const id = await queueOne(request(envelope, signer));
    await db
      .update(recipients)
      .set({ tokenVersion: signer.tokenVersion + 1, email: 'luis.nuevo@cliente.pa' })
      .where(eq(recipients.id, signer.id));
    expect(await dispatcher.deliver(id)).toBe('dropped');
    expect(mail.sent).toEqual([]);
    const [row] = await rowsFor(envelope.id);
    expect(row).toMatchObject({ status: 'dropped', payloadEncrypted: null });
  });

  it('AC-07-03: a temporary failure keeps the row queued for the retry; a permanent one fails it', async () => {
    const { envelope, signer } = await sentEnvelope();
    const id = await queueOne(request(envelope, signer));
    mail.failWith = new Error('Resend 500');
    await expect(dispatcher.deliver(id)).rejects.toThrow('Resend 500');
    let [row] = await rowsFor(envelope.id);
    expect(row).toMatchObject({ status: 'queued', attempts: 1, lastError: 'Resend 500' });
    expect(row.payloadEncrypted).not.toBeNull();

    mail.failWith = null;
    expect(await dispatcher.deliver(id)).toBe('sent');
    [row] = await rowsFor(envelope.id);
    expect(row).toMatchObject({ status: 'sent', attempts: 2, lastError: null });

    const other = await sentEnvelope();
    const refused = await queueOne(request(other.envelope, other.signer));
    mail.failWith = new PermanentDeliveryError('validation_error: invalid to');
    expect(await dispatcher.deliver(refused)).toBe('failed');
    const failed = (await rowsFor(other.envelope.id)).find((r) => r.kind === 'signing_request');
    expect(failed).toMatchObject({ status: 'failed', payloadEncrypted: null, attempts: 1 });
  });

  it('FR-07-003: after the last retry the notification is marked failed', async () => {
    const { envelope, signer } = await sentEnvelope();
    const id = await queueOne(request(envelope, signer));
    await dispatcher.giveUp(id);
    const [row] = await rowsFor(envelope.id);
    expect(row).toMatchObject({ status: 'failed', payloadEncrypted: null });
  });

  it('AC-07-10, AC-07-11: the sealed PDF is attached up to 10 MB, otherwise linked', async () => {
    const { envelope, signer } = await sentEnvelope();
    await db.insert(completedArtifacts).values({
      organizationId: t.organizationId,
      envelopeId: envelope.id,
      sealedPdfStorageKey: `sealed/${envelope.id}.pdf`,
      certificateStorageKey: `cert/${envelope.id}.pdf`,
      finalHash: 'a',
      certificateHash: 'b',
      verificationCode: `V${envelope.id.slice(0, 8)}`,
      sealCertificateFingerprint: 'c',
      sealedAt: new Date(),
    });
    const completed: EnvelopeNotification = {
      kind: 'envelope_completed',
      envelopeId: envelope.id,
      envelopeTitle: envelope.title,
      to: { name: signer.name, email: signer.email, recipientId: signer.id },
      audience: 'recipient',
    };

    objects.set(`sealed/${envelope.id}.pdf`, new Uint8Array(3 * 1024 * 1024));
    await dispatcher.deliver(await queueOne(completed));
    expect(mail.sent[0].attachments).toContainEqual(
      expect.objectContaining({
        filename: 'Contrato de arriendo.pdf',
        contentType: 'application/pdf',
      }),
    );
    expect(mail.sent[0].text).toContain('Adjuntamos el documento firmado');

    objects.set(`sealed/${envelope.id}.pdf`, new Uint8Array(14 * 1024 * 1024));
    await db.transaction((tx) => notifier.enqueue(tx, [completed]));
    await dispatcher.deliver(await queuedFor(envelope.id));
    expect(mail.sent[1].attachments?.some((a) => a.contentType === 'application/pdf')).toBe(false);
    // FR-07-031: the link opens the completed copy page, not the signing ceremony.
    const copyUrl = `${links.linkFor(signer.id, signer.tokenVersion).url}/copia`;
    expect(mail.sent[1].text).toContain(copyUrl);
    expect(mail.sent[0].text).toContain(copyUrl);
  });

  it('FR-07-040, AC-07-12: an SMS code goes to the phone with the code only', async () => {
    const { envelope, signer } = await sentEnvelope();
    await dispatcher.deliver(
      await queueOne({
        kind: 'verification_code',
        envelopeId: envelope.id,
        envelopeTitle: envelope.title,
        channel: 'sms',
        code: '482913',
        to: {
          recipientId: signer.id,
          name: 'Luis Gómez',
          email: 'luis@cliente.pa',
          phone: '+50761234567',
        },
      }),
    );
    expect(mail.sent).toEqual([]);
    // FR-07-042: the code only, never the link; one GSM segment.
    expect(sms.sent).toEqual([
      { to: '+50761234567', text: 'SignaTrak: su clave para firmar es 482913. No la comparta.' },
    ]);
    expect(fitsOneSmsSegment(sms.sent[0].text)).toBe(true);
    // AC-07-12: the trail shows the masked phone.
    const [sent] = await trail(envelope.id, 'recipient.sms_sent');
    expect(sent.payload).toEqual({ recipientId: signer.id, phone: '+507 ••••-4567' });
  });
});

describe('one email per event (BR-07-08)', () => {
  /** The sender is also a recipient, with their email typed in another case, next to Luis. */
  const enqueueFor = async (kind: 'envelope_completed' | 'expiring_soon') => {
    const { envelope, signer } = await sentEnvelope();
    const base = { envelopeId: envelope.id, envelopeTitle: envelope.title };
    const sender = { name: t.owner.name, email: t.owner.email };
    const others = [{ ...sender, email: t.owner.email.toUpperCase() }, signer].map((p) => ({
      name: p.name,
      email: p.email,
    }));
    const list: EnvelopeNotification[] =
      kind === 'envelope_completed'
        ? [
            ...others.map((to) => ({ ...base, kind, to, audience: 'recipient' as const })),
            { ...base, kind, to: sender, audience: 'sender' },
          ]
        : [
            ...others.map((to) => ({
              ...base,
              kind,
              to,
              expiresAt: envelope.expiresAt,
              audience: 'signer' as const,
            })),
            { ...base, kind, to: sender, expiresAt: envelope.expiresAt, audience: 'sender' },
          ];
    await db.transaction((tx) => notifier.enqueue(tx, list));
    return (await rowsFor(envelope.id)).map((r) => [r.toAddress.toLowerCase(), r.audience]).sort();
  };
  const owner = () => t.owner.email.toLowerCase();

  it('AC-07-16: a sender who is also a Copia recipient gets one completed email', async () => {
    expect(await enqueueFor('envelope_completed')).toEqual(
      [
        ['luis@cliente.pa', 'recipient'],
        [owner(), 'sender'],
      ].sort(),
    );
  });

  it('a sender who is also a signer gets one expiring-soon email', async () => {
    expect(await enqueueFor('expiring_soon')).toEqual(
      [
        ['luis@cliente.pa', 'signer'],
        [owner(), 'sender'],
      ].sort(),
    );
  });

  it('BR-07-02: with the sender version turned off, their copy as a recipient still goes out', async () => {
    const setCompleted = (envelopeCompleted: boolean) =>
      db
        .update(users)
        .set({
          notificationPreferences: { recipientSigned: true, envelopeCompleted, expiringSoon: true },
        })
        .where(eq(users.id, t.owner.id));
    await setCompleted(false);
    try {
      expect(await enqueueFor('envelope_completed')).toEqual(
        [
          ['luis@cliente.pa', 'recipient'],
          [owner(), 'recipient'],
        ].sort(),
      );
    } finally {
      await setCompleted(true);
    }
  });
});

async function trail(envelopeId: string, type: string) {
  return db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.envelopeId, envelopeId), eq(auditEvents.type, type)));
}

describe('DeliveryTracker (FR-07-020, FR-07-021)', () => {
  it('AC-07-06: a bounced request suppresses the address, goes on the trail and tells the sender', async () => {
    const address = `rebota-${Date.now()}@noexiste.pa`;
    const { envelope, signer } = await sentEnvelope(address);
    await dispatcher.deliver(await queueOne(request(envelope, signer)));
    const [sent] = await rowsFor(envelope.id);

    expect(
      await tracker.record(sent.providerMessageId ?? '', 'bounced', { reason: 'Permanent' }),
    ).toBe('updated');
    const rows = await rowsFor(envelope.id);
    expect(rows.find((r) => r.id === sent.id)).toMatchObject({
      status: 'bounced',
      lastError: 'Permanent',
    });
    const notice = rows.find((r) => r.kind === 'delivery_bounced');
    expect(notice).toMatchObject({
      status: 'queued',
      toAddress: t.owner.email,
      audience: 'sender',
    });
    const [suppressed] = await db
      .select()
      .from(emailSuppressions)
      .where(eq(emailSuppressions.email, address));
    expect(suppressed.reason).toBe('bounced');

    const [bounced] = await trail(envelope.id, 'recipient.email_bounced');
    expect(bounced.payload).toMatchObject({
      recipientId: signer.id,
      kind: 'signing_request',
      email: 're•••@noexiste.pa',
      status: 'bounced',
    });

    await dispatcher.deliver(notice?.id ?? '');
    expect(mail.sent.at(-1)).toMatchObject({
      to: t.owner.email,
      subject: `No pudimos entregar “Contrato de arriendo” a ${address}`,
    });

    // AC-07-07: the same event again changes nothing.
    expect(await tracker.record(sent.providerMessageId ?? '', 'bounced')).toBe('ignored');
    expect(await trail(envelope.id, 'recipient.email_bounced')).toHaveLength(1);
  });

  it('records delivery of a signing request on the trail', async () => {
    const { envelope, signer } = await sentEnvelope();
    await dispatcher.deliver(await queueOne(request(envelope, signer)));
    const [sent] = await rowsFor(envelope.id);
    const at = new Date('2026-12-14T15:00:00Z');
    expect(await tracker.record(sent.providerMessageId ?? '', 'delivered', { at })).toBe('updated');
    const [row] = await rowsFor(envelope.id);
    expect(row).toMatchObject({ status: 'delivered', deliveredAt: at });
    const [delivered] = await trail(envelope.id, 'recipient.email_delivered');
    expect(delivered.payload).toMatchObject({ kind: 'signing_request', email: 'lu•••@cliente.pa' });
    expect(await tracker.record('no-such-message', 'delivered')).toBe('unknown');
  });

  it('BR-07-05: a suppressed address gets no request, but still gets the codes it asks for', async () => {
    const address = `suprimida-${Date.now()}@noexiste.pa`;
    await db.insert(emailSuppressions).values({
      email: address,
      reason: 'bounced',
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const { envelope, signer } = await sentEnvelope(address);
    expect(await dispatcher.deliver(await queueOne(request(envelope, signer)))).toBe('failed');
    expect(mail.sent).toEqual([]);
    const rows = await rowsFor(envelope.id);
    expect(rows.find((r) => r.kind === 'signing_request')).toMatchObject({
      status: 'failed',
      lastError: 'suppressed',
    });
    expect(rows.some((r) => r.kind === 'delivery_bounced')).toBe(true);

    await db.transaction((tx) =>
      notifier.enqueue(tx, [
        {
          kind: 'verification_code',
          envelopeId: envelope.id,
          envelopeTitle: envelope.title,
          channel: 'email',
          code: '482913',
          to: { name: signer.name, email: address, phone: null },
        },
      ]),
    );
    const code = (await rowsFor(envelope.id)).find((r) => r.kind === 'verification_code');
    expect(await dispatcher.deliver(code?.id ?? '')).toBe('sent');
  });
});

describe('the bell and email preferences (FR-07-050..053)', () => {
  const bell = new InAppNotificationsService(db);
  const owner = (): Actor => ({
    kind: 'member',
    userId: t.owner.id,
    organizationId: t.organizationId,
    role: 'owner',
  });
  const colleague = (): Actor => ({
    kind: 'member',
    userId: t.member.id,
    organizationId: t.organizationId,
    role: 'member',
  });
  const signed = (envelope: EnvelopeRow): EnvelopeNotification => ({
    kind: 'recipient_signed',
    envelopeId: envelope.id,
    envelopeTitle: envelope.title,
    signerName: 'Luis Gómez',
    to: { name: t.owner.name, email: t.owner.email },
  });

  beforeEach(async () => {
    await db.update(users).set({ notificationPreferences: {} }).where(eq(users.id, t.owner.id));
    await db.delete(inAppNotifications);
  });

  it('FR-07-050: a notice to the sender is a bell item; a signer request is not', async () => {
    const { envelope, signer } = await sentEnvelope();
    await db.transaction((tx) =>
      notifier.enqueue(tx, [signed(envelope), request(envelope, signer)]),
    );
    const items = await bell.list(owner());
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'recipient_signed',
      envelopeId: envelope.id,
      params: { envelopeTitle: 'Contrato de arriendo', signerName: 'Luis Gómez' },
      readAt: null,
    });
    expect((await rowsFor(envelope.id)).map((r) => r.kind).sort()).toEqual([
      'recipient_signed',
      'signing_request',
    ]);
    // XR-03: another member does not see it.
    expect(await bell.list(colleague())).toEqual([]);
    expect(await bell.unreadCount(owner())).toBe(1);
  });

  it('AC-07-14 / FR-07-053: an email turned off is not queued, the bell item still appears', async () => {
    await db
      .update(users)
      .set({ notificationPreferences: { recipientSigned: false } })
      .where(eq(users.id, t.owner.id));
    const { envelope } = await sentEnvelope();
    await db.transaction((tx) => notifier.enqueue(tx, [signed(envelope)]));
    expect(await rowsFor(envelope.id)).toEqual([]);
    expect(await bell.unreadCount(owner())).toBe(1);
  });

  it('FR-07-052: bounces always email the sender', async () => {
    await db
      .update(users)
      .set({
        notificationPreferences: {
          recipientSigned: false,
          envelopeCompleted: false,
          expiringSoon: false,
        },
      })
      .where(eq(users.id, t.owner.id));
    const { envelope } = await sentEnvelope();
    await db.transaction((tx) =>
      notifier.enqueue(tx, [
        {
          kind: 'delivery_bounced',
          envelopeId: envelope.id,
          envelopeTitle: envelope.title,
          recipientEmail: 'b@noexiste.pa',
          to: { name: t.owner.name, email: t.owner.email },
          audience: 'sender',
        },
      ]),
    );
    expect((await rowsFor(envelope.id)).map((r) => r.kind)).toEqual(['delivery_bounced']);
    expect((await bell.list(owner()))[0].params).toMatchObject({ recipientEmail: 'b@noexiste.pa' });
  });

  it("FR-07-051: reading marks only the member's own items; mark all clears the count", async () => {
    const { envelope } = await sentEnvelope();
    await db.transaction((tx) => notifier.enqueue(tx, [signed(envelope), signed(envelope)]));
    const [first, second] = await bell.list(owner());
    expect(await bell.markRead(colleague(), [first.id])).toBe(0);
    expect(await bell.unreadCount(owner())).toBe(2);
    expect(await bell.markRead(owner(), [first.id])).toBe(1);
    expect(await bell.markAllRead(owner())).toBe(0);
    expect((await bell.list(owner())).find((i) => i.id === second.id)?.readAt).not.toBeNull();
  });

  it('FR-07-051: items older than 90 days are removed', async () => {
    const { envelope } = await sentEnvelope();
    await db.transaction((tx) => notifier.enqueue(tx, [signed(envelope)]));
    expect(await bell.purgeOld(new Date(Date.now() + 89 * 86_400_000))).toBe(0);
    expect(await bell.purgeOld(new Date(Date.now() + 91 * 86_400_000))).toBe(1);
    expect(await bell.list(owner())).toEqual([]);
  });
});

describe('the worker (FR-07-002)', () => {
  it('picks up a committed notification and sends it through pg-boss', async () => {
    const { envelope, signer } = await sentEnvelope();
    await queue.work(
      async ({ notificationId }) => void (await dispatcher.deliver(notificationId)),
      async ({ notificationId }) => dispatcher.giveUp(notificationId),
    );
    await queueOne(request(envelope, signer));
    const deadline = Date.now() + 15_000;
    let status = 'queued';
    while (status === 'queued' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
      [{ status }] = await rowsFor(envelope.id);
    }
    expect(status).toBe('sent');
    expect(mail.sent.filter((m) => m.to === 'luis@cliente.pa').length).toBeGreaterThanOrEqual(1);
  });
});
