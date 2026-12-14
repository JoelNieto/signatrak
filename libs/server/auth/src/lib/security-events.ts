import type { DatabaseExecutor } from '@signatrak/server/db';
import { securityEvents } from '@signatrak/server/db';

/** FRD-01 "Events and audit". Passwords, codes and secrets never go in a payload. */
export type SecurityEventType =
  | 'account.created'
  | 'account.email_verified'
  | 'session.signed_in'
  | 'session.sign_in_failed'
  | 'session.locked'
  | 'session.signed_out'
  | 'password.reset_requested'
  | 'password.changed'
  | 'mfa.enabled'
  | 'mfa.disabled'
  | 'mfa.recovery_used'
  | 'mfa.recovery_regenerated'
  | 'organization.switched'
  // FRD-02 "Events and audit": recorded for the acting user, organization in the payload.
  | 'org.created'
  | 'org.member_invited'
  | 'org.invitation_accepted'
  | 'org.invitation_revoked'
  | 'org.role_changed'
  | 'org.member_removed'
  | 'org.member_left'
  | 'org.ownership_transferred'
  | 'org.settings_changed'
  | 'org.branding_changed';

export interface SecurityEventInput {
  userId: string;
  type: SecurityEventType;
  ip?: string | null;
  userAgent?: string | null;
  payload?: Record<string, unknown>;
}

export async function recordSecurityEvent(
  db: DatabaseExecutor,
  event: SecurityEventInput,
): Promise<void> {
  await db.insert(securityEvents).values({
    userId: event.userId,
    type: event.type,
    ip: event.ip ?? null,
    userAgent: event.userAgent ?? null,
    payload: event.payload ?? {},
  });
}
