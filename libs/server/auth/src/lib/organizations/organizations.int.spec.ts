import { NotFoundException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { AuditService } from '@signatrak/server/audit';
import {
  RuleViolation,
  type MemberActor,
  type ServerEnv,
  type StorageService,
} from '@signatrak/server/core';
import {
  auditEvents,
  envelopes,
  invitations,
  memberships,
  templateEvents,
  templates,
  users,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import type { EnvelopeStatus, MemberRole } from '@signatrak/shared/domain';
import { LogTransport } from '@signatrak/server/notifications';
import { AccountEmails } from '../account-emails';
import { createAuth, type Auth } from '../auth';
import { BetterAuthSessions } from '../sessions';
import { InvitationAcceptance } from './invitation-acceptance';
import { hashInvitationToken } from './invitation-tokens';
import { OrganizationService } from './organization.service';

const WEB = 'http://app.test';
const handle = connectTestDatabase();
const db: Database = handle.db;
const mail = new LogTransport();
/** In-memory object storage for logos (XR-06 is covered by the storage specs). */
const stored = new Map<string, Uint8Array>();
const storage = {
  putObject: async (key: string, bytes: Uint8Array) => void stored.set(key, bytes),
  deleteObjects: async (keys: readonly string[]) => keys.forEach((k) => stored.delete(k)),
  presignDownload: async (key: string) => `https://storage.test/${key}`,
} as unknown as StorageService;
let auth: Auth;
let sessions: BetterAuthSessions;
let orgs: OrganizationService;
let acceptance: InvitationAcceptance;

beforeAll(() => {
  const env = {
    NODE_ENV: 'test',
    WEB_ORIGIN: WEB,
    BETTER_AUTH_SECRET: 'integration-secret-integration-secret-0123',
    EMAIL_FROM: 'SignaTrak <no-reply@signatrak.test>',
    PASSWORD_BREACH_CHECK: false,
  } as ServerEnv;
  const emails = new AccountEmails(mail);
  auth = createAuth({ db, env, emails });
  sessions = new BetterAuthSessions(auth, db);
  orgs = new OrganizationService(db, env, emails, new AuditService(db), storage);
  acceptance = new InvitationAcceptance(db, auth, sessions, emails);
});
afterAll(() => handle.pool.end());

let counter = 0;
const uniqueEmail = (label: string) =>
  `${label}-${Date.now().toString(36)}${counter++}@cliente.com`;
const PASSWORD = 'una frase larga y segura';
const browser = { origin: WEB, 'user-agent': 'Mozilla/5.0 (Prueba)' };

const actorOf = (t: Tenant, who: 'owner' | 'member' | 'otherMember', role?: MemberRole) =>
  ({
    kind: 'member',
    userId: t[who].id,
    organizationId: t.organizationId,
    role: role ?? (who === 'owner' ? 'owner' : 'member'),
  }) satisfies MemberActor;

async function setRole(t: Tenant, userId: string, role: MemberRole) {
  await db
    .update(memberships)
    .set({ role })
    .where(and(eq(memberships.organizationId, t.organizationId), eq(memberships.userId, userId)));
}

/** The token in the last invitation email to `email`. */
function invitationToken(email: string): string {
  const found = [...mail.sent].reverse().find((m) => m.to === email);
  if (!found) throw new Error(`no email to ${email}`);
  const token = /\/invitacion\/([\w-]+)/.exec(found.text)?.[1];
  if (!token) throw new Error('no invitation link');
  return token;
}

async function signUpAndVerify(email: string, organizationName = 'Otra Firma') {
  const res = await auth.handler(
    new Request(`${WEB}/v1/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...browser },
      body: JSON.stringify({ name: 'Luis Gómez', email, password: PASSWORD, organizationName }),
    }),
  );
  expect(res.status).toBe(200);
  const found = [...mail.sent].reverse().find((m) => m.to === email);
  const otp = /\b(\d{6})\b/.exec(found?.text ?? '')?.[1];
  const verified = await auth.handler(
    new Request(`${WEB}/v1/auth/email-otp/verify-email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...browser },
      body: JSON.stringify({ email, otp }),
    }),
  );
  expect(verified.status).toBe(200);
  const cookie = verified.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const [user] = await db.select().from(users).where(eq(users.email, email));
  return { user, cookie };
}

async function addEnvelope(t: Tenant, senderId: string, status: EnvelopeStatus) {
  const [row] = await db
    .insert(envelopes)
    .values({ organizationId: t.organizationId, senderId, title: `Sobre ${status}`, status })
    .returning();
  return row;
}

describe('invitations (FR-02-001..006)', () => {
  it('AC-02-01: an Admin invites as Member; the email carries a 7-day link and the invitation is pending', async () => {
    const t = await createTenant(db, 'Notaría Central');
    await setRole(t, t.member.id, 'admin');
    const ana = uniqueEmail('ana');
    const result = await orgs.inviteMembers(actorOf(t, 'member', 'admin'), [ana], 'member');
    expect(result).toEqual({ invited: [ana], alreadyMember: [], alreadyInvited: [] });
    const token = invitationToken(ana);
    const [row] = await db.select().from(invitations).where(eq(invitations.email, ana));
    // BR-02-04: only the hash is stored.
    expect(row.tokenHash).toBe(hashInvitationToken(token));
    expect(row.tokenHash).not.toContain(token);
    const days = (row.expiresAt.getTime() - row.createdAt.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(7);
    const pending = await orgs.invitations(actorOf(t, 'owner'));
    expect(pending.map((p) => p.email)).toEqual([ana]);
    expect(pending[0].invitedByName).toBe('Luis Miembro');
  });

  it('FR-02-005: an existing member or pending address is reported, not invited twice', async () => {
    const t = await createTenant(db);
    const ana = uniqueEmail('ana');
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    const again = await orgs.inviteMembers(
      actorOf(t, 'owner'),
      [ana, t.member.email, ana.toUpperCase()],
      'admin',
    );
    expect(again).toEqual({ invited: [], alreadyMember: [t.member.email], alreadyInvited: [ana] });
  });

  it('BR-02-03: a Member cannot invite, and nobody invites an Owner', async () => {
    const t = await createTenant(db);
    await expect(
      orgs.inviteMembers(actorOf(t, 'member'), [uniqueEmail('x')], 'member'),
    ).rejects.toBeInstanceOf(RuleViolation);
    await expect(
      orgs.inviteMembers(actorOf(t, 'owner'), [uniqueEmail('x')], 'owner'),
    ).rejects.toMatchObject({ reason: 'inviteRole' });
  });

  it('BR-02-05: at most 50 invitation emails per organization per day', async () => {
    const t = await createTenant(db);
    const batch = (n: number) => Array.from({ length: n }, () => uniqueEmail('lote'));
    await orgs.inviteMembers(actorOf(t, 'owner'), batch(20), 'member');
    await orgs.inviteMembers(actorOf(t, 'owner'), batch(20), 'member');
    await expect(
      orgs.inviteMembers(actorOf(t, 'owner'), batch(11), 'member'),
    ).rejects.toMatchObject({ reason: 'inviteDailyLimit' });
    await orgs.inviteMembers(actorOf(t, 'owner'), batch(10), 'member');
  });

  it('AC-02-02: someone without an account joins with name and password, verified and signed in to the organization', async () => {
    const t = await createTenant(db, 'Notaría Central');
    const ana = uniqueEmail('ana');
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    const token = invitationToken(ana);
    const sentBefore = mail.sent.length;

    expect(await acceptance.preview(token)).toEqual({
      organizationName: expect.stringContaining('Notaría Central'),
      email: ana,
      accountExists: false,
    });
    const accepted = await acceptance.acceptWithNewAccount(
      token,
      { name: 'Ana Pérez', password: PASSWORD },
      browser,
    );
    expect(accepted.organizationId).toBe(t.organizationId);
    const [user] = await db.select().from(users).where(eq(users.email, ana));
    expect(user.emailVerified).toBe(true);
    // No verification code was sent: the link proved the address.
    expect(mail.sent.slice(sentBefore).some((m) => m.to === ana)).toBe(false);
    const cookie = accepted.setCookies.map((c) => c.split(';')[0]).join('; ');
    // FR-02-003: the session opens in the inviting organization, as a Member.
    expect(await sessions.memberFrom({ cookie })).toEqual({
      kind: 'member',
      userId: user.id,
      organizationId: t.organizationId,
      role: 'member',
    });
    // Only one organization: the invitation's (no sign-up organization).
    const rows = await db.select().from(memberships).where(eq(memberships.userId, user.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].invitedBy).toBe(t.owner.id);
    // The inviter is told (FRD-02 "Events and audit").
    expect(mail.sent.some((m) => m.to === t.owner.email && m.subject.includes('Ana Pérez'))).toBe(
      true,
    );
  });

  it('AC-02-03: an existing account signs in, joins and the new organization becomes active', async () => {
    const t = await createTenant(db, 'Notaría Central');
    const luis = uniqueEmail('luis');
    const { user, cookie } = await signUpAndVerify(luis, 'Firma de Luis');
    await orgs.inviteMembers(actorOf(t, 'owner'), [luis], 'admin');
    const token = invitationToken(luis);
    expect((await acceptance.preview(token)).accountExists).toBe(true);
    await acceptance.acceptSignedIn(token, { ...browser, cookie });
    expect(await sessions.memberFrom({ cookie })).toMatchObject({
      organizationId: t.organizationId,
      role: 'admin',
    });
    const rows = await db.select().from(memberships).where(eq(memberships.userId, user.id));
    expect(rows).toHaveLength(2);
  });

  it('AC-02-04: signed in as another address, the invitation is refused and nothing changes', async () => {
    const t = await createTenant(db);
    const ana = uniqueEmail('ana');
    const { user, cookie } = await signUpAndVerify(uniqueEmail('luis'));
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    const token = invitationToken(ana);
    await expect(acceptance.acceptSignedIn(token, { ...browser, cookie })).rejects.toMatchObject({
      reason: 'wrongAccount',
      params: { email: ana },
    });
    const rows = await db.select().from(memberships).where(eq(memberships.userId, user.id));
    expect(rows).toHaveLength(1);
    const [inv] = await db.select().from(invitations).where(eq(invitations.email, ana));
    expect(inv.acceptedAt).toBeNull();
  });

  it('FR-02-006: the sign-up endpoint refuses an invitation token for another address', async () => {
    const t = await createTenant(db);
    const ana = uniqueEmail('ana');
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    const res = await auth.handler(
      new Request(`${WEB}/v1/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...browser },
        body: JSON.stringify({
          name: 'Intruso',
          email: uniqueEmail('intruso'),
          password: PASSWORD,
          invitationToken: invitationToken(ana),
        }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it('AC-02-05: after a resend the first link no longer works; resends are capped at 3', async () => {
    const t = await createTenant(db);
    const ana = uniqueEmail('ana');
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    const first = invitationToken(ana);
    const [inv] = await orgs.invitations(actorOf(t, 'owner'));
    await orgs.resendInvitation(actorOf(t, 'owner'), inv.id);
    const second = invitationToken(ana);
    expect(second).not.toBe(first);
    await expect(acceptance.preview(first)).rejects.toBeInstanceOf(NotFoundException);
    expect((await acceptance.preview(second)).email).toBe(ana);
    await orgs.resendInvitation(actorOf(t, 'owner'), inv.id);
    await orgs.resendInvitation(actorOf(t, 'owner'), inv.id);
    await expect(orgs.resendInvitation(actorOf(t, 'owner'), inv.id)).rejects.toMatchObject({
      reason: 'resendLimit',
    });
  });

  it('FR-02-004: a revoked invitation stops working; another organization sees it as not found', async () => {
    const t = await createTenant(db);
    const other = await createTenant(db);
    const ana = uniqueEmail('ana');
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    const token = invitationToken(ana);
    const [inv] = await orgs.invitations(actorOf(t, 'owner'));
    await expect(orgs.revokeInvitation(actorOf(other, 'owner'), inv.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await orgs.revokeInvitation(actorOf(t, 'owner'), inv.id);
    await expect(acceptance.preview(token)).rejects.toBeInstanceOf(NotFoundException);
    expect(await orgs.invitations(actorOf(t, 'owner'))).toEqual([]);
  });

  it('BR-02-04: an expired invitation reads as not found', async () => {
    const t = await createTenant(db);
    const ana = uniqueEmail('ana');
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    await db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.email, ana));
    await expect(acceptance.preview(invitationToken(ana))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('members and roles (FR-02-010..015)', () => {
  it('FR-02-010: every member sees the list, with search by name or email', async () => {
    const t = await createTenant(db);
    const all = await orgs.members(actorOf(t, 'member'));
    expect(all.map((m) => m.name)).toEqual(['Ana Dueña', 'Luis Miembro', 'Rosa Otra']);
    expect((await orgs.members(actorOf(t, 'member'), 'rosa')).map((m) => m.userId)).toEqual([
      t.otherMember.id,
    ]);
    expect((await orgs.members(actorOf(t, 'member'), 'duena-')).map((m) => m.userId)).toEqual([
      t.owner.id,
    ]);
    // Only the Owner and Admins see pending invitations.
    await expect(orgs.invitations(actorOf(t, 'member'))).rejects.toMatchObject({
      reason: 'notAllowed',
    });
  });

  it('FR-02-011: an Admin promotes a Member; the member is emailed', async () => {
    const t = await createTenant(db);
    await setRole(t, t.member.id, 'admin');
    const view = await orgs.changeMemberRole(
      actorOf(t, 'member', 'admin'),
      t.otherMember.id,
      'admin',
    );
    expect(view.role).toBe('admin');
    expect(
      mail.sent.some((m) => m.to === t.otherMember.email && m.text.includes('Administrador')),
    ).toBe(true);
  });

  it('AC-02-06: an Admin cannot demote or remove another Admin or the Owner; the Owner can', async () => {
    const t = await createTenant(db);
    await setRole(t, t.member.id, 'admin');
    await setRole(t, t.otherMember.id, 'admin');
    const admin = actorOf(t, 'member', 'admin');
    await expect(orgs.changeMemberRole(admin, t.otherMember.id, 'member')).rejects.toMatchObject({
      reason: 'roleChangeNotAllowed',
    });
    await expect(orgs.changeMemberRole(admin, t.owner.id, 'member')).rejects.toMatchObject({
      reason: 'roleChangeNotAllowed',
    });
    await expect(orgs.removeMember(admin, t.otherMember.id, t.member.id)).rejects.toMatchObject({
      reason: 'removeNotAllowed',
    });
    await expect(orgs.removeMember(admin, t.owner.id, t.member.id)).rejects.toMatchObject({
      reason: 'removeNotAllowed',
    });
    const view = await orgs.changeMemberRole(actorOf(t, 'owner'), t.otherMember.id, 'member');
    expect(view.role).toBe('member');
  });

  it('BR-02-07: a role the session still remembers but the database no longer has does not count', async () => {
    const t = await createTenant(db);
    // The session saw Luis as admin, but he was demoted since.
    await expect(
      orgs.removeMember(actorOf(t, 'member', 'admin'), t.otherMember.id, t.owner.id),
    ).rejects.toMatchObject({ reason: 'notAllowed' });
  });

  it('AC-02-07: removing a member hands drafts and open envelopes over, keeps finished ones, and ends access', async () => {
    const t = await createTenant(db);
    const m = t.member.id;
    const drafts = [await addEnvelope(t, m, 'draft'), await addEnvelope(t, m, 'draft')];
    const open = await addEnvelope(t, m, 'sent');
    const done = [
      await addEnvelope(t, m, 'completed'),
      await addEnvelope(t, m, 'completed'),
      await addEnvelope(t, m, 'completed'),
    ];
    await orgs.removeMember(actorOf(t, 'owner'), m, t.otherMember.id);

    for (const e of [...drafts, open]) {
      const [row] = await db.select().from(envelopes).where(eq(envelopes.id, e.id));
      expect(row.senderId).toBe(t.otherMember.id);
      const trail = await db.select().from(auditEvents).where(eq(auditEvents.envelopeId, e.id));
      expect(trail.map((a) => a.type)).toEqual(['envelope.reassigned']);
      expect(trail[0].payload).toEqual({ from: m, to: t.otherMember.id });
    }
    for (const e of done) {
      const [row] = await db.select().from(envelopes).where(eq(envelopes.id, e.id));
      expect(row.senderId).toBe(m);
    }
    const left = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.organizationId, t.organizationId), eq(memberships.userId, m)));
    expect(left).toEqual([]);
    expect(
      mail.sent.some((x) => x.to === t.otherMember.email && x.text.includes('(3 en total)')),
    ).toBe(true);
  });

  it('BR-02-06: the hand-over must go to someone else in the organization', async () => {
    const t = await createTenant(db);
    const other = await createTenant(db);
    await expect(
      orgs.removeMember(actorOf(t, 'owner'), t.member.id, other.owner.id),
    ).rejects.toMatchObject({ reason: 'handOverInvalid' });
    await expect(
      orgs.removeMember(actorOf(t, 'owner'), t.member.id, t.member.id),
    ).rejects.toMatchObject({ reason: 'handOverInvalid' });
  });

  it('AC-02-12: two Admins removing the same member at once: one wins, the other gets not found', async () => {
    const t = await createTenant(db);
    await setRole(t, t.otherMember.id, 'admin');
    await addEnvelope(t, t.member.id, 'draft');
    const results = await Promise.allSettled([
      orgs.removeMember(actorOf(t, 'owner'), t.member.id, t.owner.id),
      orgs.removeMember(actorOf(t, 'otherMember', 'admin'), t.member.id, t.otherMember.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(failed.reason).toBeInstanceOf(NotFoundException);
    const [draft] = await db.select().from(envelopes).where(eq(envelopes.senderId, t.owner.id));
    const [draft2] = await db
      .select()
      .from(envelopes)
      .where(eq(envelopes.senderId, t.otherMember.id));
    expect([draft, draft2].filter(Boolean)).toHaveLength(1);
  });

  it('AC-02-08: the Owner cannot leave until ownership is transferred to an Admin', async () => {
    const t = await createTenant(db);
    await expect(orgs.leaveOrganization(actorOf(t, 'owner'), null)).rejects.toMatchObject({
      reason: 'ownerCannotLeave',
    });
    const fresh = { signedInAt: new Date() };
    await expect(
      orgs.transferOwnership(actorOf(t, 'owner'), t.member.id, fresh),
    ).rejects.toMatchObject({ reason: 'transferNotAllowed' });
    await setRole(t, t.member.id, 'admin');
    await orgs.transferOwnership(actorOf(t, 'owner'), t.member.id, fresh);
    const roles = await orgs.members(actorOf(t, 'owner'));
    expect(Object.fromEntries(roles.map((r) => [r.userId, r.role]))).toEqual({
      [t.owner.id]: 'admin',
      [t.member.id]: 'owner',
      [t.otherMember.id]: 'member',
    });
    await orgs.leaveOrganization(actorOf(t, 'owner', 'admin'), null);
    expect((await orgs.members(actorOf(t, 'member', 'owner'))).map((m) => m.userId)).not.toContain(
      t.owner.id,
    );
  });

  it('FR-02-014: transferring ownership needs a fresh session (BR-01-07)', async () => {
    const t = await createTenant(db);
    await setRole(t, t.member.id, 'admin');
    await expect(
      orgs.transferOwnership(actorOf(t, 'owner'), t.member.id, {
        signedInAt: new Date(Date.now() - 3_600_000),
      }),
    ).rejects.toMatchObject({ reason: 'freshSessionRequired' });
  });

  it('BR-02-01: the database refuses a second Owner', async () => {
    const t = await createTenant(db);
    await expect(setRole(t, t.member.id, 'owner')).rejects.toThrow();
  });

  it('FR-02-013: a member with open envelopes must name who takes them when leaving', async () => {
    const t = await createTenant(db);
    await addEnvelope(t, t.member.id, 'draft');
    await expect(orgs.leaveOrganization(actorOf(t, 'member'), null)).rejects.toMatchObject({
      reason: 'handOverRequired',
    });
    await orgs.leaveOrganization(actorOf(t, 'member'), t.otherMember.id);
    const moved = await db.select().from(envelopes).where(eq(envelopes.senderId, t.otherMember.id));
    expect(moved).toHaveLength(1);
  });

  it('AC-05-11, FR-05-044: private templates go to whoever takes the work; shared ones stay', async () => {
    const t = await createTenant(db);
    const [mine, shared] = await db
      .insert(templates)
      .values([
        { organizationId: t.organizationId, ownerId: t.member.id, name: 'Privada' },
        { organizationId: t.organizationId, ownerId: t.member.id, name: 'Común', shared: true },
      ])
      .returning();
    await orgs.removeMember(actorOf(t, 'owner'), t.member.id, t.otherMember.id);
    const rows = await db
      .select()
      .from(templates)
      .where(eq(templates.organizationId, t.organizationId));
    expect(rows.find((r) => r.id === mine.id)?.ownerId).toBe(t.otherMember.id);
    expect(rows.find((r) => r.id === shared.id)?.ownerId).toBe(t.member.id);
    const events = await db
      .select()
      .from(templateEvents)
      .where(eq(templateEvents.templateId, mine.id));
    expect(events[0]).toMatchObject({
      type: 'template.updated',
      payload: { changed: ['ownerId'], from: t.member.id, to: t.otherMember.id },
    });
  });

  it('FR-05-044: leaving with nothing to hand over gives private templates to the Owner', async () => {
    const t = await createTenant(db);
    const [mine] = await db
      .insert(templates)
      .values({ organizationId: t.organizationId, ownerId: t.member.id, name: 'Privada' })
      .returning();
    await orgs.leaveOrganization(actorOf(t, 'member'), null);
    const [row] = await db.select().from(templates).where(eq(templates.id, mine.id));
    expect(row.ownerId).toBe(t.owner.id);
  });

  it('FR-02-015 / BR-01-10: a removed member with another organization moves to it on the next request', async () => {
    const t = await createTenant(db);
    const luis = uniqueEmail('luis');
    const { user, cookie } = await signUpAndVerify(luis, 'Firma de Luis');
    await orgs.inviteMembers(actorOf(t, 'owner'), [luis], 'member');
    await acceptance.acceptSignedIn(invitationToken(luis), { ...browser, cookie });
    expect((await sessions.memberFrom({ cookie }))?.organizationId).toBe(t.organizationId);
    await orgs.removeMember(actorOf(t, 'owner'), user.id, t.owner.id);
    const after = await sessions.memberFrom({ cookie });
    expect(after?.organizationId).not.toBe(t.organizationId);
  });
});

describe('organizations and settings (FR-02-020..022)', () => {
  it('FR-02-020: creating another organization makes the user its Owner', async () => {
    const t = await createTenant(db);
    const created = await orgs.createOrganization(actorOf(t, 'member'), '  Firma   Nueva ');
    expect(created).toMatchObject({ name: 'Firma Nueva', role: 'owner' });
    const [row] = await db
      .select()
      .from(memberships)
      .where(and(eq(memberships.organizationId, created.id), eq(memberships.userId, t.member.id)));
    expect(row.role).toBe('owner');
  });

  it('FR-02-021: Admins change name and defaults within range; Members cannot', async () => {
    const t = await createTenant(db);
    await expect(
      orgs.updateSettings(actorOf(t, 'member'), { defaultExpiryDays: 15 }),
    ).rejects.toMatchObject({ reason: 'notAllowed' });
    await expect(
      orgs.updateSettings(actorOf(t, 'owner'), { defaultExpiryDays: 121 }),
    ).rejects.toMatchObject({ reason: 'expiryDaysRange' });
    await expect(
      orgs.updateSettings(actorOf(t, 'owner'), { reminderIntervalDays: 15 }),
    ).rejects.toMatchObject({ reason: 'reminderIntervalRange' });
    const view = await orgs.updateSettings(actorOf(t, 'owner'), {
      name: 'Notaría Central',
      defaultExpiryDays: 15,
      reminderIntervalDays: 7,
    });
    expect(view).toMatchObject({
      name: 'Notaría Central',
      settings: {
        defaultExpiryDays: 15,
        remindersEnabled: true,
        reminderIntervalDays: 7,
        requireTwoFactor: false,
      },
    });
  });

  it('FR-02-022: the Admin requiring two-step verification must have it themselves', async () => {
    const t = await createTenant(db);
    await expect(
      orgs.updateSettings(actorOf(t, 'owner'), { requireTwoFactor: true }),
    ).rejects.toMatchObject({ reason: 'mfaRequiredForSelf' });
    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, t.owner.id));
    const view = await orgs.updateSettings(actorOf(t, 'owner'), { requireTwoFactor: true });
    expect(view.settings.requireTwoFactor).toBe(true);
  });

  it('XR-03: an API client does not manage people', async () => {
    const t = await createTenant(db);
    const api = {
      kind: 'api',
      apiKeyId: 'k',
      organizationId: t.organizationId,
      scopes: [],
    } as const;
    await expect(orgs.inviteMembers(api, [uniqueEmail('x')], 'member')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('branding (FR-02-030, FR-02-031)', () => {
  it('AC-02-11: a colour below 3:1 or Seal Gold cannot be saved; a dark one can', async () => {
    const t = await createTenant(db);
    await expect(orgs.updateBranding(actorOf(t, 'owner'), '#ffd400')).rejects.toMatchObject({
      reason: 'brandLowContrast',
    });
    await expect(orgs.updateBranding(actorOf(t, 'owner'), '#B7871A')).rejects.toMatchObject({
      reason: 'brandSealGold',
    });
    await expect(orgs.updateBranding(actorOf(t, 'member'), '#0b3d91')).rejects.toMatchObject({
      reason: 'notAllowed',
    });
    expect((await orgs.updateBranding(actorOf(t, 'owner'), '#0B3D91')).brandColour).toBe('#0b3d91');
    expect((await orgs.updateBranding(actorOf(t, 'owner'), null)).brandColour).toBeNull();
  });

  it('FR-02-030, BR-02-09: a logo is re-encoded as PNG, stored, and replaced cleanly', async () => {
    const { createCanvas } = await import('@napi-rs/canvas');
    const canvas = createCanvas(400, 120);
    canvas.getContext('2d').fillRect(0, 0, 200, 60);
    const t = await createTenant(db);
    const first = await orgs.setLogo(actorOf(t, 'owner'), await canvas.encode('jpeg'));
    expect(first.logoUrl).toMatch(/^https:\/\/storage\.test\/organizations\/.+\.png$/);
    const firstKey = first.logoUrl?.replace('https://storage.test/', '') ?? '';
    expect([...(stored.get(firstKey) ?? []).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    const second = await orgs.setLogo(actorOf(t, 'owner'), await canvas.encode('png'));
    expect(stored.has(firstKey)).toBe(false);
    await expect(
      orgs.setLogo(actorOf(t, 'owner'), new TextEncoder().encode('<svg></svg>')),
    ).rejects.toMatchObject({ reason: 'logoType' });
    const removed = await orgs.removeLogo(actorOf(t, 'owner'));
    expect(removed.logoUrl).toBeNull();
    expect(stored.has(second.logoUrl?.replace('https://storage.test/', '') ?? '')).toBe(false);
  });
});

describe('required two-step verification (FR-02-022, BR-02-10)', () => {
  it('AC-02-10: a member without it is marked pending on every request until they turn it on', async () => {
    const t = await createTenant(db);
    const ana = uniqueEmail('ana');
    await orgs.inviteMembers(actorOf(t, 'owner'), [ana], 'member');
    const accepted = await acceptance.acceptWithNewAccount(
      invitationToken(ana),
      { name: 'Ana Pérez', password: PASSWORD },
      browser,
    );
    const cookie = accepted.setCookies.map((c) => c.split(';')[0]).join('; ');
    expect((await sessions.memberFrom({ cookie }))?.twoFactorPending).toBeUndefined();

    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, t.owner.id));
    await orgs.updateSettings(actorOf(t, 'owner'), { requireTwoFactor: true });
    expect((await sessions.memberFrom({ cookie }))?.twoFactorPending).toBe(true);

    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.email, ana));
    expect((await sessions.memberFrom({ cookie }))?.twoFactorPending).toBeUndefined();
  });
});
