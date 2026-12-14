import type { MemberRole } from '@signatrak/shared/domain';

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

export interface ApiClientActor {
  kind: 'api';
  apiKeyId: string;
  organizationId: string;
  scopes: readonly string[];
}

export type Actor = MemberActor | ApiClientActor;

export function isOrgAdmin(actor: Actor): boolean {
  return actor.kind === 'member' && (actor.role === 'admin' || actor.role === 'owner');
}
