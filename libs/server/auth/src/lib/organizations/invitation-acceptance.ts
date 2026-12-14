import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { eq } from 'drizzle-orm';
import {
  DATABASE,
  RuleViolation,
  StateConflict,
  type RequestHeaders,
} from '@signatrak/server/core';
import { users, type Database } from '@signatrak/server/db';
import { AccountEmails } from '../account-emails';
import type { Auth } from '../auth';
import { recordSecurityEvent } from '../security-events';
import { BetterAuthSessions } from '../sessions';
import { BETTER_AUTH } from '../tokens';
import {
  acceptInvitation,
  findPendingInvitation,
  type PendingInvitation,
} from './invitation-tokens';

export interface InvitationPreview {
  organizationName: string;
  email: string;
  /** Whether to offer "Aceptar invitación" (sign in) or "Crear cuenta y unirme". */
  accountExists: boolean;
}

export interface Accepted {
  organizationId: string;
  /** Set-Cookie headers of the new session, when the account was created here. */
  setCookies: string[];
}

interface RequestInfo {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * FR-02-002, FR-02-003, FR-02-006: the public invitation page. A link that is
 * expired, used, revoked or replaced reads as not found (`org.invite.expired`).
 */
@Injectable()
export class InvitationAcceptance {
  private readonly logger = new Logger(InvitationAcceptance.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(BETTER_AUTH) private readonly auth: Auth,
    private readonly sessions: BetterAuthSessions,
    private readonly emails: AccountEmails,
  ) {}

  /** Only the organization's name and the invited address (FRD-02 "API surface"). */
  async preview(token: string): Promise<InvitationPreview> {
    const invitation = await this.pending(token);
    return {
      organizationName: invitation.organizationName,
      email: invitation.email,
      accountExists: Boolean(await this.userId(invitation.email)),
    };
  }

  /** FR-02-002 (existing account), FR-02-006: signed in as the invited address. */
  async acceptSignedIn(
    token: string,
    headers: RequestHeaders,
    request: RequestInfo = {},
  ): Promise<Accepted> {
    const user = await this.sessions.userFrom(headers);
    if (!user) throw new UnauthorizedException();
    const invitation = await this.pending(token);
    const [me] = await this.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, user.userId));
    if (me?.email !== invitation.email) {
      throw new StateConflict('wrongAccount', { email: invitation.email });
    }
    const ok = await this.db.transaction((tx) => acceptInvitation(tx, invitation, user.userId));
    if (!ok) throw new NotFoundException();
    // FR-02-003: the new organization becomes active in this session.
    await this.sessions.switchOrganization(headers, invitation.organizationId, request);
    await this.joined(invitation, user.userId, request);
    return { organizationId: invitation.organizationId, setCookies: [] };
  }

  /**
   * FR-02-002 (new account): creates the account with the invited address
   * already verified, joins the organization and signs in.
   */
  async acceptWithNewAccount(
    token: string,
    input: { name: string; password: string },
    headers: RequestHeaders,
    request: RequestInfo = {},
  ): Promise<Accepted> {
    const invitation = await this.pending(token);
    if (await this.userId(invitation.email)) throw new StateConflict('accountExists');
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (!name) throw new RuleViolation('nameLength', { max: 120 });
    const h = fromNodeHeaders(headers as Parameters<typeof fromNodeHeaders>[0]);
    try {
      // `invitationToken` is ours: the sign-up hooks in auth.ts read it (FR-02-002).
      const body = { email: invitation.email, password: input.password, name };
      await this.auth.api.signUpEmail({
        body: Object.assign(body, { invitationToken: token }),
        headers: h,
      });
    } catch (err) {
      throw asRuleViolation(err);
    }
    const userId = await this.userId(invitation.email);
    if (!userId) throw new NotFoundException();
    const res = await this.auth.api.signInEmail({
      body: { email: invitation.email, password: input.password },
      headers: h,
      asResponse: true,
    });
    await this.joined(invitation, userId, request);
    return { organizationId: invitation.organizationId, setCookies: res.headers.getSetCookie() };
  }

  private async pending(token: string): Promise<PendingInvitation> {
    const invitation = await findPendingInvitation(this.db, token);
    if (!invitation) throw new NotFoundException({ reason: 'invitationExpired', params: {} });
    return invitation;
  }

  private async userId(email: string): Promise<string | null> {
    const [row] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email));
    return row?.id ?? null;
  }

  private async joined(invitation: PendingInvitation, userId: string, request: RequestInfo) {
    await recordSecurityEvent(this.db, {
      userId,
      type: 'org.invitation_accepted',
      ...request,
      payload: { organizationId: invitation.organizationId, invitationId: invitation.id },
    });
    if (!invitation.invitedBy) return;
    const [inviter, joiner] = await Promise.all([
      this.db.select().from(users).where(eq(users.id, invitation.invitedBy)),
      this.db.select().from(users).where(eq(users.id, userId)),
    ]);
    if (!inviter[0] || !joiner[0]) return;
    try {
      await this.emails.send({
        kind: 'invitationAccepted',
        to: { name: inviter[0].name, email: inviter[0].email },
        params: { persona: joiner[0].name, organizacion: invitation.organizationName },
      });
    } catch (err) {
      this.logger.error(`Could not send invitationAccepted email: ${(err as Error).message}`);
    }
  }
}

/**
 * Better Auth's password checks (BR-01-01) keep their code as the reason
 * (e.g. PASSWORD_TOO_SHORT), the same codes the sign-up page already maps.
 */
function asRuleViolation(err: unknown): Error {
  if (err instanceof APIError) {
    const body = (err.body ?? {}) as { code?: string };
    return new RuleViolation(body.code || 'signUpFailed');
  }
  return err as Error;
}
