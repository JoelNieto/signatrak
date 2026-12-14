import { Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq } from 'drizzle-orm';
import {
  DATABASE,
  NoOrganization,
  SessionAuthenticator,
  type MemberActor,
  type RequestHeaders,
} from '@signatrak/server/core';
import {
  memberSessions,
  memberships,
  organizations,
  users,
  type Database,
} from '@signatrak/server/db';
import { isUuid, readOrganizationSettings } from '@signatrak/shared/domain';
import { BETTER_AUTH } from './tokens';
import { SESSION_ABSOLUTE_MS, SESSION_IDLE_MS, type Auth } from './auth';
import { recordSecurityEvent } from './security-events';

export interface SignedInUser {
  userId: string;
  sessionId: string;
  activeOrganizationId: string | null;
  /** When the session was created, for fresh-session checks (BR-01-07). */
  signedInAt: Date;
}

function toHeaders(headers: RequestHeaders): Headers {
  return fromNodeHeaders(headers as Parameters<typeof fromNodeHeaders>[0]);
}

/**
 * FR-01-012, BR-01-06, BR-01-10: the member behind a request's session cookie.
 * Better Auth checks the cookie and the absolute expiry; this adds the 12-hour
 * idle limit and re-checks the membership on every request.
 */
@Injectable()
export class BetterAuthSessions extends SessionAuthenticator {
  constructor(
    @Inject(BETTER_AUTH) private readonly auth: Auth,
    @Inject(DATABASE) private readonly db: Database,
  ) {
    super();
  }

  /** The signed-in user, whether or not they belong to an organization (FR-01-042). */
  async userFrom(headers: RequestHeaders): Promise<SignedInUser | null> {
    const cookie = headers['cookie'];
    if (!cookie || !String(cookie).includes('session_token')) return null;
    const found = await this.auth.api.getSession({ headers: toHeaders(headers) });
    if (!found) return null;
    const { session } = found;
    const now = Date.now();
    const idle = now - new Date(session.updatedAt).getTime() > SESSION_IDLE_MS;
    const tooOld = now - new Date(session.createdAt).getTime() > SESSION_ABSOLUTE_MS;
    if (idle || tooOld) {
      await this.db.delete(memberSessions).where(eq(memberSessions.id, session.id));
      return null;
    }
    return {
      userId: session.userId,
      sessionId: session.id,
      signedInAt: new Date(session.createdAt),
      activeOrganizationId:
        (session as { activeOrganizationId?: string | null }).activeOrganizationId ?? null,
    };
  }

  async memberFrom(headers: RequestHeaders): Promise<MemberActor | null> {
    const user = await this.userFrom(headers);
    if (!user) return null;
    // BR-01-10: the membership is read on every request, so a removal applies at once.
    if (user.activeOrganizationId) {
      const member = await this.membership(user.userId, user.activeOrganizationId);
      if (member) return member;
    }
    // The active organization went away: fall back to another one, or none (FR-01-042).
    const [other] = await this.db
      .select({ organizationId: memberships.organizationId })
      .from(memberships)
      .where(eq(memberships.userId, user.userId))
      .limit(1);
    if (!other) throw new NoOrganization();
    await this.db
      .update(memberSessions)
      .set({ activeOrganizationId: other.organizationId })
      .where(eq(memberSessions.id, user.sessionId));
    return this.membership(user.userId, other.organizationId);
  }

  /**
   * FR-01-040, FR-01-041: makes another organization active for this session,
   * after checking the membership. A non-member gets the same answer as a
   * missing organization (XR-03).
   */
  async switchOrganization(
    headers: RequestHeaders,
    organizationId: string,
    request: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<MemberActor> {
    const user = await this.userFrom(headers);
    if (!user) throw new UnauthorizedException();
    const member = isUuid(organizationId)
      ? await this.membership(user.userId, organizationId)
      : null;
    if (!member) throw new NotFoundException();
    await this.db
      .update(memberSessions)
      .set({ activeOrganizationId: organizationId })
      .where(eq(memberSessions.id, user.sessionId));
    await this.db
      .update(users)
      .set({ lastOrganizationId: organizationId })
      .where(eq(users.id, user.userId));
    await recordSecurityEvent(this.db, {
      userId: user.userId,
      type: 'organization.switched',
      ip: request.ip,
      userAgent: request.userAgent,
      payload: { organizationId },
    });
    return member;
  }

  private async membership(userId: string, organizationId: string): Promise<MemberActor | null> {
    const [row] = await this.db
      .select({
        role: memberships.role,
        settings: organizations.settings,
        twoFactorEnabled: users.twoFactorEnabled,
      })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(memberships.userId, userId), eq(memberships.organizationId, organizationId)));
    if (!row) return null;
    const actor: MemberActor = { kind: 'member', userId, organizationId, role: row.role };
    // FR-02-022: checked per request, so turning the setting on applies at once.
    if (readOrganizationSettings(row.settings).requireTwoFactor && !row.twoFactorEnabled) {
      actor.twoFactorPending = true;
    }
    return actor;
  }
}
