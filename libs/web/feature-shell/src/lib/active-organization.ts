import { MEMBER_ROLES, type MemberRole } from '@signatrak/shared/domain';
import type { SignedInMember } from '@signatrak/web/data-access';

export function activeOrganization(member: SignedInMember | null) {
  return member?.organizations.find((o) => o.id === member.activeOrganizationId) ?? null;
}

/** The member's role in the active organization (FRD-02), or null if unknown. */
export function activeRole(member: SignedInMember | null): MemberRole | null {
  const role = activeOrganization(member)?.role;
  return (MEMBER_ROLES as readonly string[]).includes(role ?? '') ? (role as MemberRole) : null;
}

/** Up to two initials for an avatar: "Ana María Pérez" → "AM". */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase('es-PA') ?? '')
    .join('');
}
