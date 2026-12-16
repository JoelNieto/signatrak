import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { symmetricDecrypt } from 'better-auth/crypto';
import { emailOTP, haveIBeenPwned, twoFactor } from 'better-auth/plugins';
import { asc, eq } from 'drizzle-orm';
import {
  accounts,
  authRateLimits,
  memberSessions,
  memberships,
  organizations,
  twoFactors,
  users,
  verifications,
  type Database,
} from '@signatrak/server/db';
import { FRESH_SESSION_SECONDS, type ServerEnv } from '@signatrak/server/core';
import { formatDateTime, translate } from '@signatrak/shared/i18n';
import type { AccountEmails } from './account-emails';
import { recordSecurityEvent, type SecurityEventType } from './security-events';
import { acceptInvitation, findPendingInvitation } from './organizations/invitation-tokens';
import { totpMatches } from './totp';

/** Mounted by api-rest (FRD-01 "API surface"). */
export const AUTH_BASE_PATH = '/v1/auth';

/** FR-01-022: these also need a current authenticator code in `code`. */
const NEEDS_CURRENT_CODE = new Set(['/two-factor/disable', '/two-factor/generate-backup-codes']);

/** BR-01-01 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
/** BR-01-05 */
export const LOCK_AFTER_FAILURES = 5;
export const LOCK_WINDOW_MS = 15 * 60_000;
export const LOCK_DURATION_MS = 15 * 60_000;
/** BR-01-06 */
export const SESSION_IDLE_MS = 12 * 3_600_000;
export const SESSION_ABSOLUTE_MS = 30 * 86_400_000;
/** BR-01-07 (lives in core so FRD-08 key creation can check it too) */
export { FRESH_SESSION_SECONDS };
/** BR-01-08 */
const CODE_TTL_SECONDS = 30 * 60;
const ORGANIZATION_NAME_MAX = 120;

export interface AuthDeps {
  db: Database;
  env: ServerEnv;
  emails: AccountEmails;
}

interface HookContextLike {
  headers?: Headers | null;
  request?: Request | null;
  body?: unknown;
}

function requestInfo(ctx: HookContextLike | null | undefined) {
  const headers = ctx?.headers ?? ctx?.request?.headers ?? null;
  return {
    ip: headers?.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    userAgent: headers?.get('user-agent') ?? null,
  };
}

function bodyOf(ctx: HookContextLike | null | undefined): Record<string, unknown> {
  return ctx?.body && typeof ctx.body === 'object' ? (ctx.body as Record<string, unknown>) : {};
}

const normalizeEmail = (email: unknown) =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

/**
 * FRD-01: Better Auth on our PostgreSQL (FRD-01 Decisions). Email and password
 * with a verified address (FR-01-001..004), TOTP with backup codes
 * (FR-01-020..022), Have I Been Pwned (BR-01-01), sessions that carry the
 * active organization (FR-01-040) and the account security events.
 */
export function createAuth({ db, env, emails }: AuthDeps) {
  const web = env.WEB_ORIGIN.replace(/\/$/, '');
  const links = {
    signIn: `${web}/iniciar-sesion`,
    forgot: `${web}/restablecer`,
    verify: (email: string, code: string) =>
      `${web}/verificar-correo?correo=${encodeURIComponent(email)}&codigo=${code}`,
    reset: (token: string) => `${web}/restablecer?token=${encodeURIComponent(token)}`,
  };

  async function event(
    userId: string,
    type: SecurityEventType,
    ctx?: HookContextLike | null,
    payload?: Record<string, unknown>,
  ) {
    await recordSecurityEvent(db, { userId, type, ...requestInfo(ctx), payload });
  }

  async function userByEmail(email: string) {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  /** FR-01-040: the last organization used, if still a member, else the oldest membership. */
  async function organizationFor(userId: string): Promise<string | null> {
    const [user] = await db
      .select({ last: users.lastOrganizationId })
      .from(users)
      .where(eq(users.id, userId));
    const rows = await db
      .select({ organizationId: memberships.organizationId })
      .from(memberships)
      .where(eq(memberships.userId, userId))
      .orderBy(asc(memberships.createdAt));
    if (user?.last && rows.some((r) => r.organizationId === user.last)) return user.last;
    return rows[0]?.organizationId ?? null;
  }

  const auth = betterAuth({
    appName: 'SignaTrak',
    // No usage data leaves our servers (Ley 81 de 2019).
    telemetry: { enabled: false },
    baseURL: web,
    basePath: AUTH_BASE_PATH,
    secret: env.BETTER_AUTH_SECRET,
    // FR-01-016: only the web app's origin may call these endpoints from a browser.
    trustedOrigins: [web],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { users, accounts, memberSessions, verifications, twoFactors, authRateLimits },
    }),
    user: {
      modelName: 'users',
      changeEmail: { enabled: true },
    },
    account: { modelName: 'accounts' },
    verification: { modelName: 'verifications' },
    session: {
      modelName: 'memberSessions',
      // BR-01-06: the absolute limit; the 12-hour idle limit is checked per request (sessions.ts).
      expiresIn: SESSION_ABSOLUTE_MS / 1000,
      updateAge: 3600,
      freshAge: FRESH_SESSION_SECONDS,
      additionalFields: {
        activeOrganizationId: { type: 'string', required: false, input: false },
      },
    },
    advanced: {
      database: { generateId: 'uuid' },
      cookiePrefix: 'st',
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
      // FR-01-016: Better Auth turns the Origin and CSRF checks off under
      // NODE_ENV=test; keep them on everywhere so tests see real behaviour.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    rateLimit: {
      // BR-01-05: shared by every instance; tests drive the API without it.
      enabled: env.NODE_ENV !== 'test',
      storage: 'database',
      modelName: 'authRateLimits',
      window: 60,
      max: 20,
      customRules: { '/sign-in/email': { window: 60, max: 3 } },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      // FR-01-001..004: no session until the address is verified; an existing
      // email gets the same answer as a new one (BR-01-04).
      requireEmailVerification: true,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: CODE_TTL_SECONDS,
      onExistingUserSignUp: async ({ user }) => {
        await emails.send({
          kind: 'existing',
          to: { name: user.name, email: user.email },
          params: { enlace: links.signIn },
        });
      },
      sendResetPassword: async ({ user, token }, request) => {
        await event(user.id, 'password.reset_requested', { request });
        await emails.send({
          kind: 'reset',
          to: { name: user.name, email: user.email },
          params: { enlace: links.reset(token) },
        });
      },
      onPasswordReset: async ({ user }, request) => {
        await event(user.id, 'password.changed', { request }, { via: 'reset' });
        await emails.send({
          kind: 'passwordChanged',
          to: { name: user.name, email: user.email },
          params: { fecha: formatDateTime(new Date()), enlace: links.forgot },
        });
      },
    },
    emailVerification: {
      autoSignInAfterVerification: true,
      // An unverified member who signs in gets a fresh code instead of a session.
      sendOnSignIn: true,
      afterEmailVerification: async (user, request) => {
        await event(user.id, 'account.email_verified', { request });
      },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_TTL_SECONDS,
        allowedAttempts: 5,
        storeOTP: 'hashed',
        sendVerificationOnSignUp: true,
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type !== 'email-verification') return;
          const user = await userByEmail(normalizeEmail(email));
          // FR-02-002: an invited address is verified by the invitation link itself.
          if (user?.emailVerified) return;
          await emails.send({
            kind: 'verify',
            to: { name: user?.name ?? '', email },
            params: { codigo: otp, enlace: links.verify(email, otp) },
          });
        },
      }),
      twoFactor({
        issuer: 'SignaTrak',
        twoFactorTable: 'twoFactors',
        totpOptions: { digits: 6, period: 30 },
        backupCodeOptions: { amount: 10, length: 10 },
      }),
      haveIBeenPwned({
        enabled: env.PASSWORD_BREACH_CHECK,
        customPasswordCompromisedMessage: 'passwordBreached',
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          // FR-01-001: the first organization, with the new user as its Owner.
          after: async (user, ctx) => {
            const invitationToken = bodyOf(ctx)['invitationToken'];
            if (typeof invitationToken === 'string' && invitationToken) {
              // FR-02-002: joining by invitation; the email counts as verified.
              const organizationId = await db.transaction(async (tx) => {
                const invitation = await findPendingInvitation(tx, invitationToken);
                if (!invitation || invitation.email !== normalizeEmail(user.email)) return null;
                await tx.update(users).set({ emailVerified: true }).where(eq(users.id, user.id));
                return (await acceptInvitation(tx, invitation, user.id))
                  ? invitation.organizationId
                  : null;
              });
              await event(user.id, 'account.created', ctx, { organizationId, via: 'invitation' });
              return;
            }
            const name = String(bodyOf(ctx)['organizationName'] ?? '').trim();
            const [org] = await db.insert(organizations).values({ name }).returning();
            await db
              .insert(memberships)
              .values({ organizationId: org.id, userId: user.id, role: 'owner' });
            await db.update(users).set({ lastOrganizationId: org.id }).where(eq(users.id, user.id));
            await event(user.id, 'account.created', ctx, { organizationId: org.id });
          },
        },
        update: {
          before: async (patch, ctx) => {
            if (typeof patch['twoFactorEnabled'] !== 'boolean' || !ctx) return;
            const session = (ctx as { context?: { session?: { user?: { id: string } } } }).context
              ?.session;
            const userId = session?.user?.id;
            if (!userId) return;
            const [user] = await db.select().from(users).where(eq(users.id, userId));
            if (!user || user.twoFactorEnabled === patch['twoFactorEnabled']) return;
            const enabled = patch['twoFactorEnabled'];
            await event(userId, enabled ? 'mfa.enabled' : 'mfa.disabled', ctx);
            await emails.send({
              kind: 'mfaChanged',
              to: { name: user.name, email: user.email },
              params: {
                cambio: translate(
                  enabled ? 'email.account.mfa.enabled' : 'email.account.mfa.disabled',
                ),
                fecha: formatDateTime(new Date()),
                enlace: links.forgot,
              },
            });
          },
        },
      },
      session: {
        create: {
          before: async (session) => ({
            data: { ...session, activeOrganizationId: await organizationFor(session.userId) },
          }),
          after: async (session, ctx) => {
            await event(session.userId, 'session.signed_in', ctx);
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/sign-up/email') {
          const invitationToken = bodyOf(ctx)['invitationToken'];
          const invited = invitationToken !== undefined && invitationToken !== null;
          if (invited) {
            // FR-02-002, FR-02-006: only the invited address can join this way.
            const invitation = await findPendingInvitation(db, String(invitationToken));
            if (!invitation || invitation.email !== normalizeEmail(bodyOf(ctx)['email'])) {
              throw new APIError('BAD_REQUEST', {
                code: 'INVITATION_INVALID',
                message: 'invitationExpired',
              });
            }
          }
          const name = invited ? '' : String(bodyOf(ctx)['organizationName'] ?? '').trim();
          if (!invited && (!name || name.length > ORGANIZATION_NAME_MAX)) {
            throw new APIError('BAD_REQUEST', {
              code: 'ORGANIZATION_NAME_REQUIRED',
              message: 'organizationNameRequired',
            });
          }
          // BR-01-01: the password can't be the email or the organization name.
          const password = String(bodyOf(ctx)['password'] ?? '')
            .trim()
            .toLowerCase();
          const email = normalizeEmail(bodyOf(ctx)['email']);
          if (password && (password === email || (name && password === name.toLowerCase()))) {
            throw new APIError('BAD_REQUEST', {
              code: 'PASSWORD_TOO_OBVIOUS',
              message: 'passwordTooObvious',
            });
          }
        }
        if (NEEDS_CURRENT_CODE.has(ctx.path)) {
          // FR-01-022: the password alone is not enough to weaken the second factor.
          const headers = ctx.request?.headers ?? ctx.headers;
          const found = headers ? await auth.api.getSession({ headers }) : null;
          const [row] = found
            ? await db.select().from(twoFactors).where(eq(twoFactors.userId, found.user.id))
            : [];
          const code = String(bodyOf(ctx)['code'] ?? '').trim();
          const secret = row
            ? await symmetricDecrypt({ key: ctx.context.secretConfig, data: row.secret })
            : null;
          if (!secret || !totpMatches(secret, code)) {
            throw new APIError('BAD_REQUEST', {
              code: 'INVALID_CODE',
              message: 'invalidCode',
            });
          }
        }
        if (ctx.path === '/sign-in/email') {
          // BR-01-05: a locked account is refused even with the right password.
          const user = await userByEmail(normalizeEmail(bodyOf(ctx)['email']));
          if (user?.lockedUntil && user.lockedUntil > new Date()) {
            const minutos = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
            throw new APIError('TOO_MANY_REQUESTS', {
              code: 'ACCOUNT_LOCKED',
              message: 'accountLocked',
              minutos,
            });
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const returned = ctx.context.returned;
        const failed = returned instanceof APIError || returned instanceof Error;
        if (ctx.path === '/sign-in/email') {
          const user = await userByEmail(normalizeEmail(bodyOf(ctx)['email']));
          if (!user) return;
          const status = failed ? (returned as APIError).statusCode : 200;
          if (status === 401) await countFailure(user, ctx);
          else if (!failed && user.failedSignIns > 0) {
            await db
              .update(users)
              .set({ failedSignIns: 0, failedSignInsSince: null, lockedUntil: null })
              .where(eq(users.id, user.id));
          }
          return;
        }
        if (failed) return;
        const userId = ctx.context.session?.user.id ?? ctx.context.newSession?.user.id;
        if (!userId) return;
        if (ctx.path === '/sign-out') await event(userId, 'session.signed_out', ctx);
        if (ctx.path === '/two-factor/verify-backup-code') {
          await event(userId, 'mfa.recovery_used', ctx);
          await mfaEmail(userId, translate('email.account.mfa.recoveryUsed'));
        }
        if (ctx.path === '/two-factor/generate-backup-codes') {
          await event(userId, 'mfa.recovery_regenerated', ctx);
          await mfaEmail(userId, translate('email.account.mfa.recoveryRegenerated'));
        }
        if (ctx.path === '/change-password') {
          await event(userId, 'password.changed', ctx, { via: 'profile' });
          const [user] = await db.select().from(users).where(eq(users.id, userId));
          if (user) {
            await emails.send({
              kind: 'passwordChanged',
              to: { name: user.name, email: user.email },
              params: { fecha: formatDateTime(new Date()), enlace: links.forgot },
            });
          }
        }
      }),
    },
  });
  return auth;

  async function mfaEmail(userId: string, cambio: string) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) return;
    await emails.send({
      kind: 'mfaChanged',
      to: { name: user.name, email: user.email },
      params: { cambio, fecha: formatDateTime(new Date()), enlace: links.forgot },
    });
  }

  /** BR-01-05: 5 wrong passwords within 15 minutes lock the account for 15 minutes. */
  async function countFailure(user: typeof users.$inferSelect, ctx: HookContextLike) {
    const now = new Date();
    const windowOpen =
      user.failedSignInsSince && now.getTime() - user.failedSignInsSince.getTime() < LOCK_WINDOW_MS;
    const failures = windowOpen ? user.failedSignIns + 1 : 1;
    const lock = failures >= LOCK_AFTER_FAILURES;
    await db
      .update(users)
      .set({
        failedSignIns: lock ? 0 : failures,
        failedSignInsSince: lock ? null : windowOpen ? user.failedSignInsSince : now,
        lockedUntil: lock ? new Date(now.getTime() + LOCK_DURATION_MS) : user.lockedUntil,
      })
      .where(eq(users.id, user.id));
    await event(user.id, lock ? 'session.locked' : 'session.sign_in_failed', ctx);
    if (lock) {
      await emails.send({
        kind: 'locked',
        to: { name: user.name, email: user.email },
        params: { enlace: links.forgot },
      });
    }
  }
}

export type Auth = ReturnType<typeof createAuth>;
