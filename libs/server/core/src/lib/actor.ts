import type { ApiKeyMode, ApiScope, MemberRole } from '@signatrak/shared/domain';

/**
 * Who is acting, resolved once per request. Every service method takes an
 * Actor so tenant scoping (XR-03) and role checks (XR-04) cannot be skipped.
 */
export interface MemberActor {
  kind: 'member';
  userId: string;
  organizationId: string;
  role: MemberRole;
  /**
   * FR-02-022: the organization requires two-step verification and the member
   * has not turned it on; ActorGuard then only lets `AllowPendingTwoFactor` handlers through.
   */
  twoFactorPending?: boolean;
}

/**
 * FRD-08: a request made with an API key. It acts only in its organization
 * and mode (BR-08-01), for its send-as member (D2, BR-08-03).
 */
export interface ApiClientActor {
  kind: 'api';
  apiKeyId: string;
  organizationId: string;
  scopes: readonly (ApiScope | (string & {}))[];
  /** D4: test keys see only test envelopes and live keys only live ones. Absent means live. */
  mode?: ApiKeyMode;
  /** D2: the member the key sends as; envelopes it creates are theirs. */
  sendAsUserId?: string;
}

export type Actor = MemberActor | ApiClientActor;

export function isOrgAdmin(actor: Actor): boolean {
  return actor.kind === 'member' && (actor.role === 'admin' || actor.role === 'owner');
}

/**
 * BR-01-07: sensitive actions (password, second factor, ownership transfer,
 * creating API keys) need a session created in the last ten minutes.
 */
export const FRESH_SESSION_SECONDS = 10 * 60;

export function isFreshSession(signedInAt: Date | null | undefined, now = new Date()): boolean {
  return !!signedInAt && now.getTime() - signedInAt.getTime() <= FRESH_SESSION_SECONDS * 1000;
}
