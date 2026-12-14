import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import { AuditService } from '@signatrak/server/audit';
import {
  DATABASE,
  RuleViolation,
  SERVER_ENV,
  StateConflict,
  StorageService,
  type Actor,
  type MemberActor,
  type ServerEnv,
} from '@signatrak/server/core';
import {
  envelopes,
  invitations,
  memberships,
  organizations,
  securityEvents,
  templateEvents,
  templates,
  users,
  type Database,
  type Transaction,
} from '@signatrak/server/db';
import { LogoRejected, organizationLogoToPng } from '@signatrak/server/pdf';
import {
  canChangeRole,
  checkBrandColour,
  canInviteAs,
  canLeave,
  canManageMembers,
  canRemoveMember,
  canTransferOwnership,
  isUuid,
  LIMITS,
  normalizeEmail,
  readOrganizationSettings,
  TERMINAL_ENVELOPE_STATUSES,
  validateOrganizationSettings,
  type AssignableRole,
  type MemberRole,
  type OrganizationSettings,
} from '@signatrak/shared/domain';
import { formatDateTime, translate, type MessageKey } from '@signatrak/shared/i18n';
import { AccountEmails } from '../account-emails';
import { FRESH_SESSION_SECONDS } from '../auth';
import { recordSecurityEvent, type SecurityEventType } from '../security-events';
import { invitationExpiry, newInvitationToken } from './invitation-tokens';

export interface OrganizationView {
  id: string;
  name: string;
  settings: OrganizationSettings;
  brandColour: string | null;
  /** FR-02-030: a short-lived signed URL (BR-02-09), or null without a logo. */
  logoUrl: string | null;
}

export interface MemberView {
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
  twoFactorEnabled: boolean;
  lastSignInAt: Date | null;
  joinedAt: Date;
}

export interface InvitationView {
  id: string;
  email: string;
  role: MemberRole;
  invitedByName: string | null;
  expiresAt: Date;
  expired: boolean;
  resendCount: number;
}

export interface InviteResult {
  invited: string[];
  alreadyMember: string[];
  alreadyInvited: string[];
}

export interface SettingsInput extends Partial<OrganizationSettings> {
  name?: string;
}

/** Who is asking, for security events and the fresh-session check (BR-01-07). */
export interface RequestInfo {
  ip?: string | null;
  userAgent?: string | null;
  /** When the session was created; transferring ownership needs a fresh one. */
  signedInAt?: Date | null;
}

const DAY_MS = 86_400_000;

/**
 * FRD-02: members, invitations, roles and settings of the actor's organization.
 * Every method is scoped by the actor's organization (XR-03): other
 * organizations' members and invitations look like not found.
 */
@Injectable()
export class OrganizationService {
  private readonly logger = new Logger(OrganizationService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
    private readonly emails: AccountEmails,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** FR-02-021: the organization and its settings, for every member. */
  async organization(actor: Actor): Promise<OrganizationView> {
    const [org] = await this.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, actor.organizationId));
    if (!org) throw new NotFoundException();
    return {
      id: org.id,
      name: org.name,
      settings: readOrganizationSettings(org.settings),
      brandColour: org.brandColour,
      logoUrl: org.logoStorageKey ? await this.storage.presignDownload(org.logoStorageKey) : null,
    };
  }

  /** FR-02-010: every member can see the list; search by name or email. */
  async members(actor: Actor, search?: string | null): Promise<MemberView[]> {
    const q = (search ?? '').trim().slice(0, LIMITS.maxMemberSearchLength);
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const lastSignIn = sql<Date | null>`(
      select max(${securityEvents.occurredAt}) from ${securityEvents}
      where ${securityEvents.userId} = ${users.id} and ${securityEvents.type} = 'session.signed_in'
    )`.mapWith(securityEvents.occurredAt);
    return this.db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
        twoFactorEnabled: users.twoFactorEnabled,
        lastSignInAt: lastSignIn,
        joinedAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, actor.organizationId),
          q ? or(ilike(users.name, like), ilike(users.email, like)) : undefined,
        ),
      )
      .orderBy(asc(users.name));
  }

  /** FR-02-004: pending invitations, for the Owner and Admins. */
  async invitations(actor: Actor): Promise<InvitationView[]> {
    this.requireManager(actor);
    const now = new Date();
    const rows = await this.db
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        invitedByName: users.name,
        expiresAt: invitations.expiresAt,
        resendCount: invitations.resendCount,
      })
      .from(invitations)
      .leftJoin(users, eq(users.id, invitations.invitedBy))
      .where(
        and(
          eq(invitations.organizationId, actor.organizationId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      )
      .orderBy(desc(invitations.createdAt));
    return rows.map((r) => ({ ...r, expired: r.expiresAt <= now }));
  }

  /** FR-02-001, FR-02-005, BR-02-03, BR-02-05. */
  async inviteMembers(
    actor: Actor,
    rawEmails: string[],
    role: string,
    request: RequestInfo = {},
  ): Promise<InviteResult> {
    const member = this.requireManager(actor);
    if (!canInviteAs(member.role, role)) throw new RuleViolation('inviteRole');
    const emails: string[] = [];
    for (const raw of rawEmails) {
      const email = normalizeEmail(raw);
      if (!email) throw new RuleViolation('invalidEmail', { email: raw.trim() });
      if (!emails.includes(email)) emails.push(email);
    }
    if (emails.length === 0) throw new RuleViolation('inviteEmailsRequired');
    if (emails.length > LIMITS.maxInvitesPerRequest) {
      throw new RuleViolation('tooManyInvites', { max: LIMITS.maxInvitesPerRequest });
    }

    const result: InviteResult = { invited: [], alreadyMember: [], alreadyInvited: [] };
    const sent: { email: string; token: string }[] = [];
    const org = await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      await this.requireRole(tx, member, canManageMembers);
      const members = await tx
        .select({ email: users.email })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(eq(memberships.organizationId, member.organizationId), inArray(users.email, emails)),
        );
      const pending = await tx
        .select({ email: invitations.email })
        .from(invitations)
        .where(
          and(
            eq(invitations.organizationId, member.organizationId),
            inArray(invitations.email, emails),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        );
      const isMember = new Set(members.map((m) => m.email));
      const isInvited = new Set(pending.map((p) => p.email));
      const fresh = emails.filter((e) => !isMember.has(e) && !isInvited.has(e));
      result.alreadyMember = emails.filter((e) => isMember.has(e));
      result.alreadyInvited = emails.filter((e) => !isMember.has(e) && isInvited.has(e));
      await this.checkDailyLimit(tx, member.organizationId, fresh.length);
      for (const email of fresh) {
        const { token, tokenHash } = newInvitationToken();
        const [row] = await tx
          .insert(invitations)
          .values({
            organizationId: member.organizationId,
            email,
            role: role as AssignableRole,
            tokenHash,
            invitedBy: member.userId,
            expiresAt: invitationExpiry(),
          })
          .returning({ id: invitations.id });
        await this.event(tx, member, 'org.member_invited', request, {
          invitationId: row.id,
          email,
          role,
        });
        sent.push({ email, token });
        result.invited.push(email);
      }
      return org;
    });

    const inviter = await this.userName(member.userId);
    for (const { email, token } of sent) {
      await this.mail(
        'invitation',
        { name: '', email },
        {
          invita: inviter,
          organizacion: org.name,
          rol: roleLabel(role as MemberRole),
          enlace: this.invitationLink(token),
        },
      );
    }
    return result;
  }

  /** FR-02-004, BR-02-04, BR-02-05: a new link; the old one stops working. */
  async resendInvitation(actor: Actor, invitationId: string, request: RequestInfo = {}) {
    const member = this.requireManager(actor);
    if (!isUuid(invitationId)) throw new NotFoundException();
    const { email, token, role, org } = await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      await this.requireRole(tx, member, canManageMembers);
      const [inv] = await tx
        .select()
        .from(invitations)
        .where(this.pendingInvitation(member.organizationId, invitationId))
        .for('update');
      if (!inv) throw new NotFoundException();
      if (inv.resendCount >= LIMITS.maxInvitationResends) {
        throw new RuleViolation('resendLimit', { max: LIMITS.maxInvitationResends });
      }
      await this.checkDailyLimit(tx, member.organizationId, 1);
      const { token, tokenHash } = newInvitationToken();
      await tx
        .update(invitations)
        .set({ tokenHash, expiresAt: invitationExpiry(), resendCount: inv.resendCount + 1 })
        .where(eq(invitations.id, inv.id));
      await this.event(tx, member, 'org.member_invited', request, {
        invitationId: inv.id,
        email: inv.email,
        role: inv.role,
        resend: true,
      });
      return { email: inv.email, token, role: inv.role, org };
    });
    await this.mail(
      'invitation',
      { name: '', email },
      {
        invita: await this.userName(member.userId),
        organizacion: org.name,
        rol: roleLabel(role),
        enlace: this.invitationLink(token),
      },
    );
    return true;
  }

  /** FR-02-004 */
  async revokeInvitation(actor: Actor, invitationId: string, request: RequestInfo = {}) {
    const member = this.requireManager(actor);
    if (!isUuid(invitationId)) throw new NotFoundException();
    await this.db.transaction(async (tx) => {
      await this.requireRole(tx, member, canManageMembers);
      const done = await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(this.pendingInvitation(member.organizationId, invitationId))
        .returning({ id: invitations.id, email: invitations.email });
      if (done.length === 0) throw new NotFoundException();
      await this.event(tx, member, 'org.invitation_revoked', request, {
        invitationId,
        email: done[0].email,
      });
    });
    return true;
  }

  /** FR-02-011, BR-02-03, BR-02-07 */
  async changeMemberRole(
    actor: Actor,
    userId: string,
    role: string,
    request: RequestInfo = {},
  ): Promise<MemberView> {
    const member = this.requireMember(actor);
    if (!isUuid(userId)) throw new NotFoundException();
    const org = await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      const self = await this.requireRole(tx, member, canManageMembers);
      const target = await this.memberRow(tx, member.organizationId, userId);
      if (!target) throw new NotFoundException();
      if (!canChangeRole(self, target, role)) throw new RuleViolation('roleChangeNotAllowed');
      if (target.role === role) return null;
      await tx
        .update(memberships)
        .set({ role: role as AssignableRole })
        .where(eq(memberships.id, target.id));
      await this.event(tx, member, 'org.role_changed', request, {
        userId,
        from: target.role,
        to: role,
      });
      return org;
    });
    if (org) {
      const target = await this.userRow(userId);
      if (target) {
        await this.mail('roleChanged', target, {
          organizacion: org.name,
          rol: roleLabel(role as MemberRole),
        });
      }
    }
    const [view] = (await this.members(actor)).filter((m) => m.userId === userId);
    if (!view) throw new NotFoundException();
    return view;
  }

  /**
   * FR-02-012, BR-02-06, BR-02-07: ends the member's access and moves their
   * drafts and unfinished envelopes to `handOverTo`. Two Admins removing the
   * same member at once: the second finds no member (AC-02-12).
   */
  async removeMember(
    actor: Actor,
    userId: string,
    handOverTo: string,
    request: RequestInfo = {},
  ): Promise<boolean> {
    const member = this.requireMember(actor);
    if (!isUuid(userId)) throw new NotFoundException();
    const outcome = await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      const self = await this.requireRole(tx, member, canManageMembers);
      const target = await this.memberRow(tx, member.organizationId, userId);
      if (!target) throw new NotFoundException();
      if (!canRemoveMember(self, target)) throw new RuleViolation('removeNotAllowed');
      const moved = await this.handOver(tx, member, userId, handOverTo, request);
      const templatesMoved = await this.handOverTemplates(tx, member, userId, handOverTo);
      await tx.delete(memberships).where(eq(memberships.id, target.id));
      await this.event(tx, member, 'org.member_removed', request, {
        userId,
        handOverTo,
        envelopes: moved,
        templates: templatesMoved,
      });
      return { org, moved };
    });
    const [removed, receiver] = await Promise.all([this.userRow(userId), this.userRow(handOverTo)]);
    if (removed) {
      await this.mail('memberRemoved', removed, { organizacion: outcome.org.name });
    }
    if (receiver && removed && outcome.moved > 0 && receiver.email !== removed.email) {
      await this.mail('envelopesReassigned', receiver, {
        n: outcome.moved,
        persona: removed.name,
        organizacion: outcome.org.name,
      });
    }
    return true;
  }

  /**
   * FR-02-013, BR-02-01: a Member or Admin leaves; their drafts and unfinished
   * envelopes go to `handOverTo`, which is only needed when they have some.
   */
  async leaveOrganization(
    actor: Actor,
    handOverTo: string | null | undefined,
    request: RequestInfo = {},
  ): Promise<boolean> {
    const member = this.requireMember(actor);
    const outcome = await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      const self = await this.memberRow(tx, member.organizationId, member.userId);
      if (!self) throw new NotFoundException();
      if (!canLeave(self.role)) throw new RuleViolation('ownerCannotLeave');
      const open = await this.openEnvelopeIds(tx, member.organizationId, member.userId);
      if (open.length > 0 && !handOverTo) throw new RuleViolation('handOverRequired');
      const moved =
        open.length > 0
          ? await this.handOver(tx, member, member.userId, handOverTo as string, request)
          : 0;
      // FR-05-044: private templates follow the drafts, or go to the Owner when nobody takes those.
      const templateReceiver = handOverTo ?? (await this.ownerId(tx, member.organizationId));
      const templatesMoved = templateReceiver
        ? await this.handOverTemplates(tx, member, member.userId, templateReceiver)
        : 0;
      await tx.delete(memberships).where(eq(memberships.id, self.id));
      await this.event(tx, member, 'org.member_left', request, {
        handOverTo,
        envelopes: moved,
        templates: templatesMoved,
      });
      return { org, moved };
    });
    if (outcome.moved > 0 && handOverTo) {
      const [receiver, leaver] = await Promise.all([
        this.userRow(handOverTo),
        this.userRow(member.userId),
      ]);
      if (receiver && leaver) {
        await this.mail('envelopesReassigned', receiver, {
          n: outcome.moved,
          persona: leaver.name,
          organizacion: outcome.org.name,
        });
      }
    }
    return true;
  }

  /** FR-02-014, BR-02-01, BR-01-07: the Owner hands ownership to an Admin. */
  async transferOwnership(
    actor: Actor,
    userId: string,
    request: RequestInfo = {},
  ): Promise<boolean> {
    const member = this.requireMember(actor);
    if (!isUuid(userId)) throw new NotFoundException();
    const signedInAt = request.signedInAt?.getTime() ?? 0;
    if (Date.now() - signedInAt > FRESH_SESSION_SECONDS * 1000) {
      throw new RuleViolation('freshSessionRequired');
    }
    const org = await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      const self = await this.requireRole(tx, member, (r) => r === 'owner');
      const target = await this.memberRow(tx, member.organizationId, userId);
      if (!target) throw new NotFoundException();
      if (!canTransferOwnership(self, target)) throw new RuleViolation('transferNotAllowed');
      // Demote first: the partial unique index allows one Owner at a time (BR-02-01).
      await tx.update(memberships).set({ role: 'admin' }).where(eq(memberships.id, self.id));
      await tx.update(memberships).set({ role: 'owner' }).where(eq(memberships.id, target.id));
      await this.event(tx, member, 'org.ownership_transferred', request, {
        from: member.userId,
        to: userId,
      });
      return org;
    });
    const [previous, next] = await Promise.all([this.userRow(member.userId), this.userRow(userId)]);
    if (previous && next) {
      const params = {
        organizacion: org.name,
        nuevo: next.name,
        anterior: previous.name,
        fecha: formatDateTime(new Date()),
      };
      await this.mail('ownershipTransferred', previous, params);
      await this.mail('ownershipTransferred', next, params);
    }
    return true;
  }

  /**
   * FR-02-020: a new organization with the actor as its Owner. The caller
   * makes it active (POST /v1/session/organization).
   */
  async createOrganization(actor: Actor, rawName: string, request: RequestInfo = {}) {
    const member = this.requireMember(actor);
    const name = organizationName(rawName);
    const org = await this.db.transaction(async (tx) => {
      const [org] = await tx.insert(organizations).values({ name }).returning();
      await tx
        .insert(memberships)
        .values({ organizationId: org.id, userId: member.userId, role: 'owner' });
      await recordSecurityEvent(tx, {
        userId: member.userId,
        type: 'org.created',
        ip: request.ip,
        userAgent: request.userAgent,
        payload: { organizationId: org.id },
      });
      return org;
    });
    return { id: org.id, name: org.name, role: 'owner' as const };
  }

  /** FR-02-021, FR-02-022, BR-02-08 */
  async updateSettings(
    actor: Actor,
    input: SettingsInput,
    request: RequestInfo = {},
  ): Promise<OrganizationView> {
    const member = this.requireManager(actor);
    const { name: rawName, ...patch } = input;
    const settingsPatch = Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined && v !== null),
    ) as Partial<OrganizationSettings>;
    const violation = validateOrganizationSettings(settingsPatch);
    if (violation) throw new RuleViolation(violation.reason, violation.params);
    const name = rawName === undefined || rawName === null ? undefined : organizationName(rawName);
    if (settingsPatch.requireTwoFactor) {
      // FR-02-022: the Admin turning it on must have it themselves.
      const self = await this.userRow(member.userId);
      if (!self?.twoFactorEnabled) throw new RuleViolation('mfaRequiredForSelf');
    }
    await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      await this.requireRole(tx, member, canManageMembers);
      const before = readOrganizationSettings(org.settings);
      const settings = { ...before, ...settingsPatch };
      await tx
        .update(organizations)
        .set({ settings, ...(name ? { name } : {}) })
        .where(eq(organizations.id, org.id));
      const changed = Object.keys(settingsPatch).filter(
        (k) =>
          before[k as keyof OrganizationSettings] !== settings[k as keyof OrganizationSettings],
      );
      if (name && name !== org.name) changed.push('name');
      if (changed.length > 0) {
        await this.event(tx, member, 'org.settings_changed', request, { changed });
      }
    });
    return this.organization(actor);
  }

  /** FR-02-031: the brand colour, or null for the SignaTrak colour. */
  async updateBranding(
    actor: Actor,
    colour: string | null,
    request: RequestInfo = {},
  ): Promise<OrganizationView> {
    const member = this.requireManager(actor);
    let brandColour: string | null = null;
    if (colour !== null && colour.trim() !== '') {
      const checked = checkBrandColour(colour);
      if (!checked.ok) throw new RuleViolation(checked.problem);
      brandColour = checked.colour;
    }
    await this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      await this.requireRole(tx, member, canManageMembers);
      if (org.brandColour === brandColour) return;
      await tx.update(organizations).set({ brandColour }).where(eq(organizations.id, org.id));
      await this.event(tx, member, 'org.branding_changed', request, { brandColour });
    });
    return this.organization(actor);
  }

  /** FR-02-030, BR-02-09: re-encoded and stored like documents (XR-06). */
  async setLogo(
    actor: Actor,
    bytes: Uint8Array,
    request: RequestInfo = {},
  ): Promise<OrganizationView> {
    const member = this.requireManager(actor);
    let png: Buffer;
    try {
      png = await organizationLogoToPng(bytes);
    } catch (err) {
      if (err instanceof LogoRejected) throw new RuleViolation(err.problem);
      throw err;
    }
    const key = `organizations/${member.organizationId}/logo/${randomUUID()}.png`;
    await this.storage.putObject(key, png, 'image/png');
    const previous = await this.replaceLogo(member, key, request);
    if (previous) await this.storage.deleteObjects([previous]).catch(() => undefined);
    return this.organization(actor);
  }

  /** FR-02-030: back to no logo. */
  async removeLogo(actor: Actor, request: RequestInfo = {}): Promise<OrganizationView> {
    const member = this.requireManager(actor);
    const previous = await this.replaceLogo(member, null, request);
    if (previous) await this.storage.deleteObjects([previous]).catch(() => undefined);
    return this.organization(actor);
  }

  // ---------------------------------------------------------------------------

  private async replaceLogo(member: MemberActor, key: string | null, request: RequestInfo) {
    return this.db.transaction(async (tx) => {
      const org = await this.lockOrganization(tx, member.organizationId);
      await this.requireRole(tx, member, canManageMembers);
      await tx
        .update(organizations)
        .set({ logoStorageKey: key })
        .where(eq(organizations.id, org.id));
      await this.event(tx, member, 'org.branding_changed', request, { logo: key !== null });
      return org.logoStorageKey;
    });
  }

  /** BR-02-06: moves drafts and unfinished envelopes, one audit event each. */
  private async handOver(
    tx: Transaction,
    actor: MemberActor,
    fromUserId: string,
    toUserId: string,
    request: RequestInfo,
  ): Promise<number> {
    if (!isUuid(toUserId) || toUserId === fromUserId) throw new RuleViolation('handOverInvalid');
    const receiver = await this.memberRow(tx, actor.organizationId, toUserId);
    if (!receiver) throw new RuleViolation('handOverInvalid');
    const ids = await this.openEnvelopeIds(tx, actor.organizationId, fromUserId);
    if (ids.length === 0) return 0;
    await tx
      .update(envelopes)
      .set({ senderId: toUserId })
      .where(and(eq(envelopes.organizationId, actor.organizationId), inArray(envelopes.id, ids)));
    for (const envelopeId of ids) {
      await this.audit.record(tx, {
        organizationId: actor.organizationId,
        envelopeId,
        type: 'envelope.reassigned',
        actor: { kind: 'member', userId: actor.userId },
        payload: { from: fromUserId, to: toUserId },
        ip: request.ip,
        userAgent: request.userAgent,
      });
    }
    return ids.length;
  }

  /**
   * FR-05-044: the member's private templates move to `toUserId`; shared ones
   * stay as they are and keep working. One template event each.
   */
  private async handOverTemplates(
    tx: Transaction,
    actor: MemberActor,
    fromUserId: string,
    toUserId: string,
  ): Promise<number> {
    if (toUserId === fromUserId) return 0;
    const moved = await tx
      .update(templates)
      .set({ ownerId: toUserId, updatedAt: sql`now()` })
      .where(
        and(
          eq(templates.organizationId, actor.organizationId),
          eq(templates.ownerId, fromUserId),
          eq(templates.shared, false),
        ),
      )
      .returning({ id: templates.id });
    if (moved.length > 0) {
      await tx.insert(templateEvents).values(
        moved.map((t) => ({
          organizationId: actor.organizationId,
          templateId: t.id,
          type: 'template.updated',
          actor: { kind: 'member', userId: actor.userId },
          payload: { changed: ['ownerId'], from: fromUserId, to: toUserId },
        })),
      );
    }
    return moved.length;
  }

  private async ownerId(tx: Transaction, organizationId: string): Promise<string | null> {
    const [row] = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.organizationId, organizationId), eq(memberships.role, 'owner')))
      .limit(1);
    return row?.userId ?? null;
  }

  private async openEnvelopeIds(
    tx: Transaction,
    organizationId: string,
    senderId: string,
  ): Promise<string[]> {
    const rows = await tx
      .select({ id: envelopes.id })
      .from(envelopes)
      .where(
        and(
          eq(envelopes.organizationId, organizationId),
          eq(envelopes.senderId, senderId),
          notInArray(envelopes.status, [...TERMINAL_ENVELOPE_STATUSES]),
        ),
      )
      .for('update');
    return rows.map((r) => r.id);
  }

  /** BR-02-07: serializes membership changes per organization. */
  private async lockOrganization(tx: Transaction, organizationId: string) {
    const [org] = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .for('update');
    if (!org) throw new NotFoundException();
    return org;
  }

  /** BR-02-07: the role as stored now, not as the session saw it. */
  private async requireRole(
    tx: Transaction,
    actor: MemberActor,
    allowed: (role: MemberRole) => boolean,
  ) {
    const self = await this.memberRow(tx, actor.organizationId, actor.userId);
    if (!self) throw new NotFoundException();
    if (!allowed(self.role)) throw new RuleViolation('notAllowed');
    return self;
  }

  private async memberRow(tx: Transaction | Database, organizationId: string, userId: string) {
    const [row] = await tx
      .select({ id: memberships.id, userId: memberships.userId, role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.organizationId, organizationId), eq(memberships.userId, userId)));
    return row ?? null;
  }

  private pendingInvitation(organizationId: string, invitationId: string) {
    return and(
      eq(invitations.id, invitationId),
      eq(invitations.organizationId, organizationId),
      isNull(invitations.acceptedAt),
      isNull(invitations.revokedAt),
    );
  }

  /** BR-02-05: invitation emails per organization in the last 24 hours. */
  private async checkDailyLimit(tx: Transaction, organizationId: string, adding: number) {
    if (adding === 0) return;
    const [row] = await tx
      .select({ n: count() })
      .from(securityEvents)
      .where(
        and(
          eq(securityEvents.type, 'org.member_invited'),
          sql`${securityEvents.payload}->>'organizationId' = ${organizationId}`,
          gt(securityEvents.occurredAt, new Date(Date.now() - DAY_MS)),
        ),
      );
    if ((row?.n ?? 0) + adding > LIMITS.invitationEmailsPerOrganizationPerDay) {
      throw new StateConflict('inviteDailyLimit', {
        max: LIMITS.invitationEmailsPerOrganizationPerDay,
      });
    }
  }

  private requireMember(actor: Actor): MemberActor {
    // API clients (FRD-08) do not manage people.
    if (actor.kind !== 'member') throw new NotFoundException();
    return actor;
  }

  private requireManager(actor: Actor): MemberActor {
    const member = this.requireMember(actor);
    if (!canManageMembers(member.role)) throw new RuleViolation('notAllowed');
    return member;
  }

  private async event(
    tx: Transaction,
    actor: MemberActor,
    type: SecurityEventType,
    request: RequestInfo,
    payload: Record<string, unknown>,
  ) {
    await recordSecurityEvent(tx, {
      userId: actor.userId,
      type,
      ip: request.ip,
      userAgent: request.userAgent,
      payload: { organizationId: actor.organizationId, ...payload },
    });
  }

  private async userRow(userId: string) {
    const [row] = await this.db
      .select({
        name: users.name,
        email: users.email,
        twoFactorEnabled: users.twoFactorEnabled,
      })
      .from(users)
      .where(eq(users.id, userId));
    return row ?? null;
  }

  private async userName(userId: string): Promise<string> {
    return (await this.userRow(userId))?.name ?? '';
  }

  private invitationLink(token: string): string {
    return `${this.env.WEB_ORIGIN.replace(/\/$/, '')}/invitacion/${token}`;
  }

  /** Emails go out after the change commits; a failed send is logged, not undone. */
  private async mail(
    kind: Parameters<AccountEmails['send']>[0]['kind'],
    to: { name: string; email: string },
    params: Record<string, string | number>,
  ) {
    try {
      await this.emails.send({ kind, to, params });
    } catch (err) {
      this.logger.error(`Could not send ${kind} email: ${(err as Error).message}`);
    }
  }
}

export function roleLabel(role: MemberRole): string {
  return translate(`org.role.${role}` as MessageKey);
}

function organizationName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name || name.length > LIMITS.maxOrganizationNameLength) {
    throw new RuleViolation('organizationNameLength', {
      max: LIMITS.maxOrganizationNameLength,
    });
  }
  return name;
}
