import { describe, expect, it } from 'vitest';
import {
  canChangeRole,
  canInviteAs,
  canLeave,
  canManageMembers,
  canRemoveMember,
  canTransferOwnership,
  type MemberRef,
} from './organization-roles';

const owner: MemberRef = { userId: 'o', role: 'owner' };
const admin: MemberRef = { userId: 'a', role: 'admin' };
const admin2: MemberRef = { userId: 'a2', role: 'admin' };
const member: MemberRef = { userId: 'm', role: 'member' };
const member2: MemberRef = { userId: 'm2', role: 'member' };

describe('organization roles', () => {
  it('BR-02-02: Owner and Admins manage members; Members only see the list', () => {
    expect(canManageMembers('owner')).toBe(true);
    expect(canManageMembers('admin')).toBe(true);
    expect(canManageMembers('member')).toBe(false);
  });

  it('BR-02-03: invitations are for Member or Admin, never Owner', () => {
    expect(canInviteAs('admin', 'member')).toBe(true);
    expect(canInviteAs('admin', 'admin')).toBe(true);
    expect(canInviteAs('owner', 'owner')).toBe(false);
    expect(canInviteAs('member', 'member')).toBe(false);
  });

  it('FR-02-011: Owner and Admins promote a Member and demote back', () => {
    expect(canChangeRole(admin, member, 'admin')).toBe(true);
    expect(canChangeRole(owner, member, 'admin')).toBe(true);
    expect(canChangeRole(member, member2, 'admin')).toBe(false);
  });

  it('AC-02-06: an Admin cannot demote another Admin or the Owner; the Owner can demote an Admin', () => {
    expect(canChangeRole(admin, admin2, 'member')).toBe(false);
    expect(canChangeRole(admin, owner, 'member')).toBe(false);
    expect(canChangeRole(owner, admin, 'member')).toBe(true);
  });

  it('FR-02-011: nobody changes their own role, and no one is made Owner this way', () => {
    expect(canChangeRole(admin, admin, 'member')).toBe(false);
    expect(canChangeRole(owner, admin, 'owner')).toBe(false);
  });

  it('AC-02-06: an Admin cannot remove another Admin or the Owner; the Owner can remove an Admin', () => {
    expect(canRemoveMember(admin, member)).toBe(true);
    expect(canRemoveMember(admin, admin2)).toBe(false);
    expect(canRemoveMember(admin, owner)).toBe(false);
    expect(canRemoveMember(owner, admin)).toBe(true);
    expect(canRemoveMember(member, member2)).toBe(false);
    expect(canRemoveMember(owner, owner)).toBe(false);
  });

  it('AC-02-08: the Owner cannot leave; Admins and Members can', () => {
    expect(canLeave('owner')).toBe(false);
    expect(canLeave('admin')).toBe(true);
    expect(canLeave('member')).toBe(true);
  });

  it('FR-02-014: only the Owner transfers, and only to an Admin', () => {
    expect(canTransferOwnership(owner, admin)).toBe(true);
    expect(canTransferOwnership(owner, member)).toBe(false);
    expect(canTransferOwnership(admin, admin2)).toBe(false);
  });
});
