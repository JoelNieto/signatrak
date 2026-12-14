import { NotFoundException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import {
  accounts,
  memberSessions,
  memberships,
  organizations,
  securityEvents,
  twoFactors,
  users,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant } from '@signatrak/server/db/testing';
import { NoOrganization, type ServerEnv } from '@signatrak/server/core';
import { LogTransport } from '@signatrak/server/notifications';
import { AccountEmails } from './account-emails';
import { createAuth, type Auth } from './auth';
import { BetterAuthSessions } from './sessions';
import { AccountService } from './account.service';

const WEB = 'http://app.test';
const handle = connectTestDatabase();
const db: Database = handle.db;
const mail = new LogTransport();
let auth: Auth;
let sessions: BetterAuthSessions;

beforeAll(() => {
  const env = {
    NODE_ENV: 'test',
    WEB_ORIGIN: WEB,
    BETTER_AUTH_SECRET: 'integration-secret-integration-secret-0123',
    EMAIL_FROM: 'SignaTrak <no-reply@signatrak.test>',
    PASSWORD_BREACH_CHECK: false,
  } as ServerEnv;
  auth = createAuth({ db, env, emails: new AccountEmails(mail) });
  sessions = new BetterAuthSessions(auth, db);
});
afterAll(() => handle.pool.end());

let counter = 0;
const uniqueEmail = (label: string) =>
  `${label}-${Date.now().toString(36)}${counter++}@cliente.com`;
const PASSWORD = 'una frase larga y segura';

/** Calls Better Auth the way the browser does: through its handler, from the web app's origin. */
async function call(
  path: string,
  body?: Record<string, unknown>,
  cookie = '',
  origin = WEB,
): Promise<{ status: number; json: Record<string, unknown>; cookie: string }> {
  const res = await auth.handler(
    new Request(`${WEB}/v1/auth${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        'content-type': 'application/json',
        origin,
        cookie,
        'user-agent': 'Mozilla/5.0 (Prueba)',
        'x-forwarded-for': '190.0.0.7',
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  const set = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  const jar = new Map(
    [...cookie.split('; ').filter(Boolean), ...set].map((c) => [c.split('=')[0], c] as const),
  );
  const text = await res.text();
  return {
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    cookie: [...jar.values()].filter((c) => !c.endsWith('=')).join('; '),
  };
}

function lastEmailTo(email: string) {
  const found = [...mail.sent].reverse().find((m) => m.to === email);
  if (!found) throw new Error(`no email to ${email}`);
  return found;
}

const codeIn = (text: string) => /\b(\d{6})\b/.exec(text)?.[1] ?? '';

/** Signs up and verifies, returning the session cookie (FR-01-001, FR-01-002). */
async function newMember(label = 'ana', organizationName = 'Notaría Central') {
  const email = uniqueEmail(label);
  const signUp = await call('/sign-up/email', {
    name: 'Ana Pérez',
    email,
    password: PASSWORD,
    organizationName,
  });
  expect(signUp.status).toBe(200);
  const code = codeIn(lastEmailTo(email).text);
  const verified = await call('/email-otp/verify-email', { email, otp: code });
  expect(verified.status).toBe(200);
  const [user] = await db.select().from(users).where(eq(users.email, email));
  return { email, user, cookie: verified.cookie };
}

/** RFC 6238 with SHA-1, 6 digits, 30 s: what an authenticator app shows. */
function totp(base32: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of base32.replace(/=+$/, '').toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  }
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

describe('sign-up and verification (FR-01-001..004)', () => {
  it('AC-01-01: creates the user, the organization and an Owner membership, then signs in after the code', async () => {
    const { user, cookie } = await newMember('alta', 'Notaría Central');
    expect(user.emailVerified).toBe(true);
    const [membership] = await db
      .select({ role: memberships.role, name: organizations.name, id: organizations.id })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .where(eq(memberships.userId, user.id));
    expect(membership).toMatchObject({ role: 'owner', name: 'Notaría Central' });
    const actor = await sessions.memberFrom({ cookie });
    expect(actor).toEqual({
      kind: 'member',
      userId: user.id,
      organizationId: membership.id,
      role: 'owner',
    });
  });

  it('FR-01-003: no session before the email is verified', async () => {
    const email = uniqueEmail('sinverificar');
    const signUp = await call('/sign-up/email', {
      name: 'Luis',
      email,
      password: PASSWORD,
      organizationName: 'Bienes Raíces Luis',
    });
    expect(await sessions.memberFrom({ cookie: signUp.cookie })).toBeNull();
    const signIn = await call('/sign-in/email', { email, password: PASSWORD });
    expect(signIn.status).toBe(403);
    expect(await sessions.memberFrom({ cookie: signIn.cookie })).toBeNull();
  });

  it('AC-01-03 / BR-01-04: an existing email gets the same answer and a sign-in email', async () => {
    const { email } = await newMember('repetida');
    const before = mail.sent.length;
    const again = await call('/sign-up/email', {
      name: 'Otra persona',
      email,
      password: 'otra frase distinta y larga',
      organizationName: 'Otra firma',
    });
    expect(again.status).toBe(200);
    expect(mail.sent.slice(before).map((m) => m.subject)).toEqual([
      'Alguien intentó crear una cuenta con tu correo',
    ]);
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(1);
  });

  it('FR-01-001: refuses a sign-up without an organization name, and a 11-character password (BR-01-01)', async () => {
    const noOrg = await call('/sign-up/email', {
      name: 'Ana',
      email: uniqueEmail('sinorg'),
      password: PASSWORD,
    });
    expect(noOrg.status).toBe(400);
    expect(noOrg.json['code']).toBe('ORGANIZATION_NAME_REQUIRED');
    const short = await call('/sign-up/email', {
      name: 'Ana',
      email: uniqueEmail('corta'),
      password: 'once-chars!',
      organizationName: 'Firma',
    });
    expect(short.status).toBe(400);
    const obvious = await call('/sign-up/email', {
      name: 'Ana',
      email: uniqueEmail('obvia'),
      password: 'Firma Legal Panamá',
      organizationName: 'Firma Legal Panamá',
    });
    expect(obvious.status).toBe(400);
    expect(obvious.json['code']).toBe('PASSWORD_TOO_OBVIOUS');
  });
});

describe('sign-in, lockout and sessions (FR-01-010..016, BR-01-05, BR-01-06)', () => {
  it('AC-01-04: a wrong password and an unknown email look the same', async () => {
    const { email } = await newMember('igual');
    const wrongPassword = await call('/sign-in/email', {
      email,
      password: 'no es la clave correcta',
    });
    const wrongEmail = await call('/sign-in/email', {
      email: uniqueEmail('nadie'),
      password: 'no es la clave correcta',
    });
    expect(wrongPassword.status).toBe(401);
    expect(wrongEmail.status).toBe(401);
    expect(wrongPassword.json['code']).toBe(wrongEmail.json['code']);
  });

  it('AC-01-05: the 6th attempt after 5 wrong passwords is refused even when right, and the owner is emailed', async () => {
    const { email } = await newMember('bloqueo');
    for (let i = 0; i < 5; i++) {
      expect(
        (await call('/sign-in/email', { email, password: `clave equivocada ${i}x` })).status,
      ).toBe(401);
    }
    const right = await call('/sign-in/email', { email, password: PASSWORD });
    expect(right.status).toBe(429);
    expect(right.json['code']).toBe('ACCOUNT_LOCKED');
    expect(lastEmailTo(email).subject).toBe('Bloqueamos el acceso a tu cuenta por 15 minutos');

    await db
      .update(users)
      .set({ lockedUntil: new Date(Date.now() - 1000) })
      .where(eq(users.email, email));
    expect((await call('/sign-in/email', { email, password: PASSWORD })).status).toBe(200);
  });

  it('AC-01-11 / BR-01-06: a session idle for 12 hours no longer authenticates', async () => {
    const { user, cookie } = await newMember('inactiva');
    expect(await sessions.memberFrom({ cookie })).not.toBeNull();
    await db
      .update(memberSessions)
      .set({ updatedAt: sql`now() - interval '13 hours'` })
      .where(eq(memberSessions.userId, user.id));
    expect(await sessions.memberFrom({ cookie })).toBeNull();
  });

  it('FR-01-015: signing out ends the session on the server', async () => {
    const { cookie } = await newMember('salida');
    expect((await call('/sign-out', {}, cookie)).status).toBe(200);
    expect(await sessions.memberFrom({ cookie })).toBeNull();
  });

  it('AC-01-12 / FR-01-016: a request from another origin is refused', async () => {
    const { cookie } = await newMember('origen');
    const res = await call('/sign-out', {}, cookie, 'https://evil.example');
    expect(res.status).toBe(403);
    expect(await sessions.memberFrom({ cookie })).not.toBeNull();
  });
});

describe('organizations in the session (FR-01-040..042, BR-01-10)', () => {
  it('AC-01-09: switching checks the membership; another organization looks not found', async () => {
    const { user, cookie } = await newMember('dos');
    const other = await createTenant(db, 'Segunda');
    await db
      .insert(memberships)
      .values({ organizationId: other.organizationId, userId: user.id, role: 'member' });
    const actor = await sessions.switchOrganization({ cookie }, other.organizationId);
    expect(actor).toMatchObject({ organizationId: other.organizationId, role: 'member' });
    expect(await sessions.memberFrom({ cookie })).toMatchObject({
      organizationId: other.organizationId,
    });
    const stranger = await createTenant(db, 'Ajena');
    await expect(
      sessions.switchOrganization({ cookie }, stranger.organizationId),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('AC-01-10: a removed member falls back to their other organization, or to none', async () => {
    const { user, cookie } = await newMember('removida');
    const other = await createTenant(db, 'Tercera');
    await db
      .insert(memberships)
      .values({ organizationId: other.organizationId, userId: user.id, role: 'member' });
    const first = await sessions.memberFrom({ cookie });
    await db.delete(memberships).where(eq(memberships.organizationId, first!.organizationId));
    expect(await sessions.memberFrom({ cookie })).toMatchObject({
      organizationId: other.organizationId,
    });
    await db.delete(memberships).where(eq(memberships.userId, user.id));
    await expect(sessions.memberFrom({ cookie })).rejects.toBeInstanceOf(NoOrganization);
  });
});

describe('second factor (FR-01-020..022)', () => {
  async function withTotp() {
    const member = await newMember('mfa');
    const enable = await call('/two-factor/enable', { password: PASSWORD }, member.cookie);
    expect(enable.status).toBe(200);
    const secret = new URL(String(enable.json['totpURI'])).searchParams.get('secret')!;
    const backupCodes = enable.json['backupCodes'] as string[];
    expect(backupCodes).toHaveLength(10);
    const confirm = await call('/two-factor/verify-totp', { code: totp(secret) }, member.cookie);
    expect(confirm.status).toBe(200);
    return { ...member, cookie: confirm.cookie, secret, backupCodes };
  }

  it('AC-01-06: with TOTP on, the password alone gives no session; the code does', async () => {
    const { email, secret, user } = await withTotp();
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row.twoFactorEnabled).toBe(true);
    const first = await call('/sign-in/email', { email, password: PASSWORD });
    expect(first.json['twoFactorRedirect']).toBe(true);
    expect(await sessions.memberFrom({ cookie: first.cookie })).toBeNull();
    const second = await call('/two-factor/verify-totp', { code: totp(secret) }, first.cookie);
    expect(second.status).toBe(200);
    expect(await sessions.memberFrom({ cookie: second.cookie })).toMatchObject({ userId: user.id });
    const types = (
      await db.select().from(securityEvents).where(eq(securityEvents.userId, user.id))
    ).map((e) => e.type);
    expect(types).toContain('mfa.enabled');
  });

  it('AC-01-07: a backup code works once', async () => {
    const { email, backupCodes, user } = await withTotp();
    const first = await call('/sign-in/email', { email, password: PASSWORD });
    const used = await call(
      '/two-factor/verify-backup-code',
      { code: backupCodes[0] },
      first.cookie,
    );
    expect(used.status).toBe(200);
    const again = await call('/sign-in/email', { email, password: PASSWORD });
    const reused = await call(
      '/two-factor/verify-backup-code',
      { code: backupCodes[0] },
      again.cookie,
    );
    expect(reused.status).toBe(401);
    const types = (
      await db.select().from(securityEvents).where(eq(securityEvents.userId, user.id))
    ).map((e) => e.type);
    expect(types).toContain('mfa.recovery_used');
  });

  it('AC-01-14 / BR-01-09: the TOTP secret and backup codes are stored encrypted, the password as a hash', async () => {
    const { user, secret, backupCodes } = await withTotp();
    const [stored] = await db.select().from(twoFactors).where(eq(twoFactors.userId, user.id));
    expect(stored.secret).not.toContain(secret);
    expect(stored.backupCodes).not.toContain(backupCodes[0]);
    const [account] = await db.select().from(accounts).where(eq(accounts.userId, user.id));
    expect(account.password).not.toContain(PASSWORD);
    expect(account.password).toMatch(/^[0-9a-f]+:[0-9a-f]+$/);
  });

  it('FR-01-022: turning the second factor off needs the password and a current code', async () => {
    const { cookie, secret, user } = await withTotp();
    const noCode = await call('/two-factor/disable', { password: PASSWORD }, cookie);
    expect(noCode.status).toBe(400);
    const wrong = await call('/two-factor/disable', { password: PASSWORD, code: '000000' }, cookie);
    expect(wrong.json['code']).toBe('INVALID_CODE');
    const codes = await call('/two-factor/generate-backup-codes', { password: PASSWORD }, cookie);
    expect(codes.status).toBe(400);
    const off = await call(
      '/two-factor/disable',
      { password: PASSWORD, code: totp(secret) },
      cookie,
    );
    expect(off.json).toEqual({ status: true });
    expect(off.status).toBe(200);
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row.twoFactorEnabled).toBe(false);
  });
});

describe('password reset (FR-01-030..033)', () => {
  it('AC-01-08: a reset by email ends every session and the new password works', async () => {
    const { email, cookie } = await newMember('reset');
    const other = await call('/sign-in/email', { email, password: PASSWORD });
    expect(await sessions.memberFrom({ cookie: other.cookie })).not.toBeNull();

    const request = await call('/request-password-reset', { email });
    expect(request.status).toBe(200);
    const link = /https?:\/\/\S+/.exec(lastEmailTo(email).text)![0];
    const token = new URL(link).searchParams.get('token')!;
    const newPassword = 'otra frase larga y nueva';
    expect((await call('/reset-password', { newPassword, token })).status).toBe(200);

    expect(await sessions.memberFrom({ cookie })).toBeNull();
    expect(await sessions.memberFrom({ cookie: other.cookie })).toBeNull();
    expect(lastEmailTo(email).subject).toBe('Tu contraseña de SignaTrak cambió');
    expect((await call('/sign-in/email', { email, password: newPassword })).status).toBe(200);
  });

  it('BR-01-04: asking for a reset for an unknown email answers the same and sends nothing', async () => {
    const email = uniqueEmail('desconocido');
    const res = await call('/request-password-reset', { email });
    expect(res.status).toBe(200);
    expect(mail.sent.some((m) => m.to === email)).toBe(false);
  });
});

describe('me (FRD-01 API surface)', () => {
  it("lists only the member's own organizations, with the active one", async () => {
    const { user, cookie } = await newMember('yo');
    const other = await createTenant(db, 'Otra firma');
    await db
      .insert(memberships)
      .values({ organizationId: other.organizationId, userId: user.id, role: 'admin' });
    await createTenant(db, 'Ajena del todo');
    const actor = await sessions.memberFrom({ cookie });
    const me = await new AccountService(db).me(actor!);
    expect(me).toMatchObject({ id: user.id, emailVerified: true, twoFactorEnabled: false });
    expect(me.activeOrganizationId).toBe(actor!.organizationId);
    expect(me.organizations).toHaveLength(2);
    expect(me.organizations.map((o) => o.role).sort()).toEqual(['admin', 'owner']);
  });
});

describe('profile (FR-01-014, FR-01-032, FR-01-050)', () => {
  it('FR-01-032: changing the password ends the other sessions and keeps this one', async () => {
    const { email, cookie } = await newMember('cambio');
    const other = await call('/sign-in/email', { email, password: PASSWORD });
    const listed = await call('/list-sessions', undefined, cookie);
    expect(Array.isArray(listed.json) ? listed.json : []).toHaveLength(2);
    const changed = await call(
      '/change-password',
      {
        currentPassword: PASSWORD,
        newPassword: 'otra frase larga y segura',
        revokeOtherSessions: true,
      },
      cookie,
    );
    expect(changed.status).toBe(200);
    expect(await sessions.memberFrom({ cookie: other.cookie })).toBeNull();
    expect(await sessions.memberFrom({ cookie: changed.cookie })).not.toBeNull();
  });

  it('FR-01-050: the name can change; events list only my own, newest first', async () => {
    const { cookie } = await newMember('perfil');
    const actor = (await sessions.memberFrom({ cookie }))!;
    const account = new AccountService(db);
    const me = await account.updateProfile(actor, { name: '  Ana   María ' });
    expect(me.name).toBe('Ana María');
    await expect(account.updateProfile(actor, { name: ' ' })).rejects.toMatchObject({
      reason: 'nameLength',
    });
    await newMember('ajeno');
    const events = await account.securityEvents(actor);
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(['account.created', 'session.signed_in']),
    );
    const times = events.map((e) => e.occurredAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(new Set(events.map((e) => e.userAgent))).toEqual(new Set(['Mozilla/5.0 (Prueba)']));
  });
});
