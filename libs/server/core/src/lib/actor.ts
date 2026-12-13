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
