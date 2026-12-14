import type { MemberRole } from './enums';

/** Roles a member can be invited as or moved between (BR-02-03); ownership only moves by transfer. */
export const ASSIGNABLE_ROLES = ['admin', 'member'] as const satisfies readonly MemberRole[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export function isAssignableRole(role: string): role is AssignableRole {
  return (ASSIGNABLE_ROLES as readonly string[]).includes(role);
}

/** BR-02-02: the Owner and Admins run the organization; Members see the member list only. */
export function canManageMembers(role: MemberRole): boolean {
  return role === 'owner' || role === 'admin';
}

/** BR-02-03: an Owner or Admin invites as Member or Admin; nobody invites an Owner. */
export function canInviteAs(actorRole: MemberRole, role: string): boolean {
  return canManageMembers(actorRole) && isAssignableRole(role);
}

export interface MemberRef {
  userId: string;
  role: MemberRole;
}

/**
 * FR-02-011, BR-02-03: the Owner and Admins move a Member to Admin and back;
 * only the Owner changes another Admin; nobody changes their own role or the Owner's.
 */
export function canChangeRole(actor: MemberRef, target: MemberRef, role: string): boolean {
  if (!canManageMembers(actor.role) || !isAssignableRole(role)) return false;
  if (actor.userId === target.userId || target.role === 'owner') return false;
  if (target.role === 'admin' && actor.role !== 'owner') return false;
  return true;
}

/**
 * FR-02-012, BR-02-01, BR-02-03: the Owner removes Admins and Members, an Admin
 * only Members. Nobody removes the Owner, and leaving is its own action.
 */
export function canRemoveMember(actor: MemberRef, target: MemberRef): boolean {
  if (!canManageMembers(actor.role)) return false;
  if (actor.userId === target.userId || target.role === 'owner') return false;
  if (target.role === 'admin' && actor.role !== 'owner') return false;
  return true;
}

/** FR-02-013, BR-02-01: the Owner cannot leave until ownership is transferred. */
export function canLeave(role: MemberRole): boolean {
  return role !== 'owner';
}

/** FR-02-014: only the Owner, and only to an Admin. */
export function canTransferOwnership(actor: MemberRef, target: MemberRef): boolean {
  return actor.role === 'owner' && actor.userId !== target.userId && target.role === 'admin';
}
