import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import {
  invitations,
  memberships,
  organizations,
  users,
  type DatabaseExecutor,
  type InvitationRow,
} from '@signatrak/server/db';
import { LIMITS } from '@signatrak/shared/domain';

const DAY_MS = 86_400_000;

/** BR-02-04: a random 32-byte token in the link; only its hash is stored. */
export function newInvitationToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInvitationToken(token) };
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function invitationExpiry(from = new Date()): Date {
  return new Date(from.getTime() + LIMITS.invitationValidityDays * DAY_MS);
}

export interface PendingInvitation extends InvitationRow {
  organizationName: string;
}

/**
 * BR-02-04: the invitation behind a link, only while it is pending (not
 * accepted, revoked, replaced by a resend or expired) and its organization exists.
 */
export async function findPendingInvitation(
  db: DatabaseExecutor,
  token: string,
  now = new Date(),
): Promise<PendingInvitation | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const [row] = await db
    .select({ invitation: invitations, organizationName: organizations.name })
    .from(invitations)
    .innerJoin(organizations, eq(organizations.id, invitations.organizationId))
    .where(
      and(
        eq(invitations.tokenHash, hashInvitationToken(token)),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, now),
      ),
    );
  return row ? { ...row.invitation, organizationName: row.organizationName } : null;
}

/**
 * FR-02-002, FR-02-003: adds the membership, marks the invitation used and
 * makes its organization the one the next session opens in. Returns false if
 * someone else used it first (BR-02-04). Call inside a transaction.
 */
export async function acceptInvitation(
  tx: DatabaseExecutor,
  invitation: InvitationRow,
  userId: string,
): Promise<boolean> {
  const used = await tx
    .update(invitations)
    .set({ acceptedAt: new Date() })
    .where(
      and(
        eq(invitations.id, invitation.id),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
      ),
    )
    .returning({ id: invitations.id });
  if (used.length === 0) return false;
  await tx
    .insert(memberships)
    .values({
      organizationId: invitation.organizationId,
      userId,
      role: invitation.role,
      invitedBy: invitation.invitedBy,
    })
    .onConflictDoNothing();
  await tx
    .update(users)
    .set({ lastOrganizationId: invitation.organizationId })
    .where(eq(users.id, userId));
  return true;
}
