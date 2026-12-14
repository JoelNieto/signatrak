import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  auditEvents,
  envelopes,
  organizations,
  recipients,
  signerSessions,
  verificationCodes,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import type { Actor, EnvelopeNotification, StorageService } from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { LIMITS } from '@signatrak/shared/domain';
import { env, links, recordingNotifier, sentEnvelope } from '../testing/fixtures';
import { SignerAccess } from './signer-access';
import { SignerIdentityService } from './signer-identity.service';
import { SignerSessionRequired, SigningLinkUnavailable } from './signing-errors';

/** FR-02-030: only presigned logo URLs are needed here. */
const fakeLogoStorage = {
  presignDownload: async (key: string) => `https://storage.test/${key}`,
} as unknown as StorageService;
const handle = connectTestDatabase();
const db: Database = handle.db;
const notifier = recordingNotifier();
const access = new SignerAccess(db, links);
const identity = new SignerIdentityService(
  db,
  env,
  access,
  new AuditService(db),
  notifier,
  links,
  fakeLogoStorage,
);

let org: Tenant;
beforeAll(async () => {
  org = await createTenant(db, 'Acme');
});
afterAll(() => handle.pool.end());
beforeEach(() => {
  notifier.sent.length = 0;
});

const lastCode = (): string => {
  const n = notifier.sent.at(-1) as Extract<EnvelopeNotification, { kind: 'verification_code' }>;
  expect(n.kind).toBe('verification_code');
  return n.code;
};
const at = (base: Date, ms: number) => new Date(base.getTime() + ms);
const events = async (envelopeId: string, type: string) =>
  db
    .select()
    .from(auditEvents)
    .where(and(eq(auditEvents.envelopeId, envelopeId), eq(auditEvents.type, type)));
const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { reason?: string; params?: Record<string, unknown>; getStatus?: () => number };
  }
  throw new Error('expected a rejection');
}

describe('link summary (FR-04-002, FR-04-003)', () => {
  it('AC-04-01: before verification only sender, organization, title and masked destination', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria', email: 'maria.perez@cliente.com' }]);
    const summary = await identity.summary({ token: e.tokens['Maria'] });
    expect(summary).toEqual({
      state: 'ready',
      senderName: org.owner.name,
      organizationName: expect.stringContaining('Acme'),
      branding: { colour: null, logoUrl: null },
      envelopeTitle: 'Contrato de servicios',
      channel: 'email',
      destination: 'ma•••@cliente.com',
      verified: false,
      lockedForSeconds: 0,
    });
    // Nothing about documents or fields.
    expect(JSON.stringify(summary)).not.toMatch(/contrato\.pdf|Por favor/);
  });

  it('AC-02-11: the summary carries the organization logo and colour for the header', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria', email: 'maria.perez@cliente.com' }]);
    await db
      .update(organizations)
      .set({ brandColour: '#0b3d91', logoStorageKey: 'organizations/x/logo/l.png' })
      .where(eq(organizations.id, org.organizationId));
    try {
      const summary = await identity.summary({ token: e.tokens['Maria'] });
      expect(summary).toMatchObject({
        branding: {
          colour: '#0b3d91',
          logoUrl: 'https://storage.test/organizations/x/logo/l.png',
        },
      });
    } finally {
      await db
        .update(organizations)
        .set({ brandColour: null, logoStorageKey: null })
        .where(eq(organizations.id, org.organizationId));
    }
  });

  it('FR-04-003: unknown and forged tokens show the generic invalid page', async () => {
    expect(await identity.summary({ token: 'nada' })).toEqual({
      state: 'unavailable',
      problem: 'invalid',
      params: {},
    });
  });

  it('FR-04-003: a voided envelope shows the sender and the reason', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    await db
      .update(envelopes)
      .set({ status: 'voided', voidReason: 'Monto incorrecto' })
      .where(eq(envelopes.id, e.envelope.id));
    expect(await identity.summary({ token: e.tokens['Maria'] })).toEqual({
      state: 'unavailable',
      problem: 'voided',
      params: { remitente: org.owner.name, motivo: 'Monto incorrecto' },
    });
  });

  it('FR-04-003: a link replaced by a correction says so', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    await db.update(recipients).set({ tokenVersion: 2 }).where(eq(recipients.id, e.signers[0].id));
    const summary = await identity.summary({ token: e.tokens['Maria'] });
    expect(summary).toMatchObject({ state: 'unavailable', problem: 'replaced' });
  });

  it('FR-04-001: a signer whose routing turn has not started has no working link', async () => {
    const e = await sentEnvelope(
      db,
      org,
      [{ name: 'Ana' }, { name: 'Beto', order: 2, status: 'pending' }],
      { routing: true },
    );
    expect(await identity.summary({ token: e.tokens['Beto'] })).toMatchObject({
      problem: 'invalid',
    });
  });
});

describe('codes and verification (FR-04-010..012, BR-04-01..04)', () => {
  it('AC-04-02: the right code within 10 minutes starts a session and marks the signer Visto once', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }, { name: 'Jose' }]);
    const token = e.tokens['Maria'];
    const t0 = new Date();
    const sent = await identity.sendCode({ token }, t0);
    expect(sent).toMatchObject({ channel: 'email', resendInSeconds: 60 });

    const { sessionSecret } = await identity.verify(
      { token, ip: '200.1.2.3', userAgent: 'Prueba/1.0' },
      lastCode(),
      at(t0, 9 * 60_000),
    );
    expect(sessionSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const [maria] = await db.select().from(recipients).where(eq(recipients.id, e.signers[0].id));
    expect(maria.status).toBe('viewed');
    const [env1] = await db.select().from(envelopes).where(eq(envelopes.id, e.envelope.id));
    expect(env1.status).toBe('viewed');
    const viewed = await events(e.envelope.id, 'recipient.viewed');
    expect(viewed).toHaveLength(1);
    expect(viewed[0]).toMatchObject({ ip: '200.1.2.3', userAgent: 'Prueba/1.0' });

    // Coming back later needs a new code, but is not a second "viewed".
    await identity.sendCode({ token }, at(t0, 20 * 60_000));
    await identity.verify({ token }, lastCode(), at(t0, 21 * 60_000));
    expect(await events(e.envelope.id, 'recipient.viewed')).toHaveLength(1);
  });

  it('BR-04-01: a code expires after 10 minutes and is single-use', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    const token = e.tokens['Maria'];
    const t0 = new Date();
    await identity.sendCode({ token }, t0);
    const code = lastCode();
    expect((await rejection(identity.verify({ token }, code, at(t0, 10 * 60_000)))).reason).toBe(
      'codeExpired',
    );

    await identity.sendCode({ token }, at(t0, 11 * 60_000));
    const second = lastCode();
    await identity.verify({ token }, second, at(t0, 12 * 60_000));
    expect((await rejection(identity.verify({ token }, second, at(t0, 12 * 60_000)))).reason).toBe(
      'codeExpired',
    );
  });

  it('BR-04-01: requesting a new code invalidates the previous one', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    const token = e.tokens['Maria'];
    const t0 = new Date();
    await identity.sendCode({ token }, t0);
    const first = lastCode();
    await identity.sendCode({ token }, at(t0, 61_000));
    const second = lastCode();
    if (first !== second) {
      expect((await rejection(identity.verify({ token }, first, at(t0, 62_000)))).reason).toBe(
        'codeInvalid',
      );
    }
    await identity.verify({ token }, second, at(t0, 63_000));
  });

  it('BR-04-02: resend after 60 seconds, at most 5 per hour', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    const token = e.tokens['Maria'];
    const t0 = new Date();
    await identity.sendCode({ token }, t0);
    const tooSoon = await rejection(identity.sendCode({ token }, at(t0, 30_000)));
    expect(tooSoon).toMatchObject({ reason: 'codeTooSoon', params: { retryAfterSeconds: 30 } });
    for (let i = 1; i < 5; i++) await identity.sendCode({ token }, at(t0, i * 61_000));
    const hourly = await rejection(identity.sendCode({ token }, at(t0, 6 * 61_000)));
    expect(hourly.reason).toBe('codeHourlyLimit');
    expect(notifier.sent).toHaveLength(5);
  });

  it('AC-04-03: the 6th try after 5 wrong codes is refused for 15 minutes and audited', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    const token = e.tokens['Maria'];
    const t0 = new Date();
    await identity.sendCode({ token }, t0);
    const code = lastCode();
    const remaining: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      const err = await rejection(identity.verify({ token }, wrongCode(code), at(t0, 1000)));
      expect(err.reason).toBe('codeInvalid');
      remaining.push(err.params?.['n']);
    }
    expect(remaining).toEqual([4, 3, 2, 1]);
    expect(
      (await rejection(identity.verify({ token }, wrongCode(code), at(t0, 2000)))).reason,
    ).toBe('locked');
    // Even the right code is refused while locked.
    expect((await rejection(identity.verify({ token }, code, at(t0, 3000)))).reason).toBe('locked');
    expect((await rejection(identity.sendCode({ token }, at(t0, 5 * 60_000)))).reason).toBe(
      'locked',
    );
    expect(await events(e.envelope.id, 'recipient.code_failed')).toHaveLength(5);
    expect(await events(e.envelope.id, 'recipient.verification_locked')).toHaveLength(1);
    expect(await identity.summary({ token }, at(t0, 2000))).toMatchObject({
      lockedForSeconds: LIMITS.verificationLockoutMs / 1000,
    });

    // After 15 minutes a new code works.
    const later = at(t0, 2000 + LIMITS.verificationLockoutMs);
    await identity.sendCode({ token }, later);
    await identity.verify({ token }, lastCode(), at(later, 1000));
  });

  it('BR-04-04: codes are stored only as hashes and never written to the audit trail', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    await identity.sendCode({ token: e.tokens['Maria'] });
    const code = lastCode();
    const [row] = await db
      .select()
      .from(verificationCodes)
      .where(eq(verificationCodes.recipientId, e.signers[0].id));
    expect(row.codeHash).not.toContain(code);
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    const trail = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.envelopeId, e.envelope.id));
    expect(JSON.stringify(trail)).not.toContain(code);
    expect(trail.find((t) => t.type === 'recipient.code_sent')?.payload).toMatchObject({
      channel: 'email',
      destination: expect.stringContaining('•••'),
    });
  });

  it('FR-04-010: with SMS the code goes to the phone', async () => {
    const e = await sentEnvelope(db, org, [
      { name: 'Maria', verification: 'sms', phone: '+50761234567' },
    ]);
    const sent = await identity.sendCode({ token: e.tokens['Maria'] });
    expect(sent.destination).toBe('+507 ••••-4567');
    expect(notifier.sent.at(-1)).toMatchObject({ channel: 'sms', to: { phone: '+50761234567' } });
  });

  it('FR-07-041: without an SMS provider the code goes by email', async () => {
    const noSms = new SignerIdentityService(
      db,
      { SIGNING_TOKEN_SECRET: env.SIGNING_TOKEN_SECRET },
      access,
      new AuditService(db),
      notifier,
      links,
      fakeLogoStorage,
    );
    const e = await sentEnvelope(db, org, [
      { name: 'Maria', verification: 'sms', phone: '+50761234567' },
    ]);
    const sent = await noSms.sendCode({ token: e.tokens['Maria'] });
    expect(sent.channel).toBe('email');
    expect(notifier.sent.at(-1)).toMatchObject({ kind: 'verification_code', channel: 'email' });
  });

  it('BR-07-07: at most 3 SMS codes per recipient per hour', async () => {
    const e = await sentEnvelope(db, org, [
      { name: 'Maria', verification: 'sms', phone: '+50761234567' },
    ]);
    const token = e.tokens['Maria'];
    const t0 = new Date();
    for (let i = 0; i < 3; i++) await identity.sendCode({ token }, at(t0, i * 61_000));
    const blocked = await rejection(identity.sendCode({ token }, at(t0, 3 * 61_000)));
    expect(blocked.reason).toBe('codeHourlyLimit');
    expect(notifier.sent).toHaveLength(3);
  });

  it('FR-04-013: pasted codes with spaces are accepted', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Maria' }]);
    const token = e.tokens['Maria'];
    await identity.sendCode({ token });
    const code = lastCode();
    await identity.verify({ token }, `${code.slice(0, 3)} ${code.slice(3)}`);
  });
});

describe('signer session (FR-04-011, BR-04-05)', () => {
  async function verified(name = 'Maria') {
    const e = await sentEnvelope(db, org, [{ name }]);
    const token = e.tokens[name];
    const t0 = new Date();
    await identity.sendCode({ token }, t0);
    const { sessionSecret } = await identity.verify({ token }, lastCode(), t0);
    return { e, token, sessionSecret, t0 };
  }

  it('is active until 30 minutes without activity; activity restarts the timer', async () => {
    const { token, sessionSecret, t0 } = await verified();
    const touch = (ms: number) =>
      db.transaction((tx) => access.verified(tx, { token, sessionSecret }, at(t0, ms)));
    await touch(25 * 60_000);
    await touch(50 * 60_000);
    expect(await identity.summary({ token, sessionSecret }, at(t0, 51 * 60_000))).toMatchObject({
      verified: true,
    });
    expect(await rejection(touch(81 * 60_000))).toBeInstanceOf(SignerSessionRequired);
  });

  it('BR-04-13 / AC-04-12: a correction ends the session; the old link says replaced', async () => {
    const { e, token, sessionSecret } = await verified();
    await db.update(recipients).set({ tokenVersion: 2 }).where(eq(recipients.id, e.signers[0].id));
    const err = await rejection(
      db.transaction((tx) => access.verified(tx, { token, sessionSecret })),
    );
    expect(err).toBeInstanceOf(SigningLinkUnavailable);
    expect(err.reason).toBe('link.replaced');
    expect(err.getStatus?.()).toBe(410);
  });

  it("BR-04-06: a session never works with another signer's link", async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Ana' }, { name: 'Beto' }]);
    await identity.sendCode({ token: e.tokens['Ana'] });
    const { sessionSecret } = await identity.verify({ token: e.tokens['Ana'] }, lastCode());
    const err = await rejection(
      db.transaction((tx) => access.verified(tx, { token: e.tokens['Beto'], sessionSecret })),
    );
    expect(err).toBeInstanceOf(SignerSessionRequired);
  });
});

describe('member signing from the app (FR-04-004)', () => {
  const asMember = (tenant: Tenant, userId: string): Actor => ({
    kind: 'member',
    userId,
    organizationId: tenant.organizationId,
    role: 'member',
  });

  it('a member addressed by email skips the code and is marked Visto', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Luis', email: org.member.email }]);
    const start = await identity.startAsMember(asMember(org, org.member.id), e.envelope.id, {
      ip: '10.0.0.1',
    });
    expect(start.token).toBe(e.tokens['Luis']);
    expect(start.sessionSecret).not.toBeNull();
    const [session] = await db
      .select()
      .from(signerSessions)
      .where(eq(signerSessions.recipientId, e.signers[0].id));
    expect(session.method).toBe('member');
    expect(await events(e.envelope.id, 'recipient.viewed')).toHaveLength(1);
    expect(notifier.sent).toHaveLength(0);
  });

  it('with SMS the member still verifies by code', async () => {
    const e = await sentEnvelope(db, org, [
      { name: 'Luis', email: org.member.email, verification: 'sms', phone: '+50761234567' },
    ]);
    const start = await identity.startAsMember(asMember(org, org.member.id), e.envelope.id, {});
    expect(start.sessionSecret).toBeNull();
  });

  it('XR-03: another member, or a member of another organization, gets not found', async () => {
    const e = await sentEnvelope(db, org, [{ name: 'Luis', email: org.member.email }]);
    await expect(
      identity.startAsMember(asMember(org, org.otherMember.id), e.envelope.id, {}),
    ).rejects.toMatchObject({ status: 404 });
    const other = await createTenant(db, 'Otra');
    await expect(
      identity.startAsMember(asMember(other, other.member.id), e.envelope.id, {}),
    ).rejects.toMatchObject({ status: 404 });
  });
});
