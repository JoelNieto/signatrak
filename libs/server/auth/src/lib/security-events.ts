import type { Database } from '@signatrak/server/db';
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
  | 'organization.switched';

export interface SecurityEventInput {
  userId: string;
  type: SecurityEventType;
  ip?: string | null;
  userAgent?: string | null;
  payload?: Record<string, unknown>;
}

export async function recordSecurityEvent(db: Database, event: SecurityEventInput): Promise<void> {
  await db.insert(securityEvents).values({
    userId: event.userId,
    type: event.type,
    ip: event.ip ?? null,
    userAgent: event.userAgent ?? null,
    payload: event.payload ?? {},
  });
}
