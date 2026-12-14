import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, desc, eq } from 'drizzle-orm';
import { DATABASE, RuleViolation, type Actor } from '@signatrak/server/core';
import {
  memberships,
  organizations,
  securityEvents,
  users,
  type Database,
} from '@signatrak/server/db';
import {
  notificationPreferencesOf,
  readOrganizationSettings,
  type MemberRole,
  type NotificationPreferences,
} from '@signatrak/shared/domain';

export interface MyOrganization {
  id: string;
  name: string;
  role: MemberRole;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  organizations: MyOrganization[];
  activeOrganizationId: string;
  /** FR-02-022: the active organization requires two-step verification. */
  twoFactorRequired: boolean;
  /** FR-07-052: the member emails that are on. */
  notificationPreferences: NotificationPreferences;
}

export interface MySecurityEvent {
  id: string;
  type: string;
  ip: string | null;
  userAgent: string | null;
  occurredAt: Date;
}

export const NAME_MAX_LENGTH = 120;
const EVENTS_SHOWN = 50;

/** FRD-01 "API surface": the signed-in member, for the shell, header and switcher. */
@Injectable()
export class AccountService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async me(actor: Actor): Promise<Me> {
    // API clients (FRD-08) have no person behind them.
    if (actor.kind !== 'member') throw new NotFoundException();
    const [user] = await this.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        emailVerified: users.emailVerified,
        twoFactorEnabled: users.twoFactorEnabled,
        notificationPreferences: users.notificationPreferences,
      })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user) throw new NotFoundException();
    // XR-03: only the organizations this user belongs to.
    const orgs = await this.db
      .select({ id: organizations.id, name: organizations.name, role: memberships.role })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .where(eq(memberships.userId, actor.userId))
      .orderBy(asc(organizations.name));
    const [active] = await this.db
      .select({ settings: organizations.settings })
      .from(organizations)
      .where(eq(organizations.id, actor.organizationId));
    return {
      ...user,
      notificationPreferences: notificationPreferencesOf(user.notificationPreferences),
      organizations: orgs,
      activeOrganizationId: actor.organizationId,
      twoFactorRequired: readOrganizationSettings(active?.settings).requireTwoFactor,
    };
  }

  /** FR-01-050: the member's display name. */
  async updateProfile(actor: Actor, input: { name: string }): Promise<Me> {
    if (actor.kind !== 'member') throw new NotFoundException();
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > NAME_MAX_LENGTH) {
      throw new RuleViolation('nameLength', { max: NAME_MAX_LENGTH });
    }
    await this.db
      .update(users)
      .set({ name, updatedAt: new Date() })
      .where(eq(users.id, actor.userId));
    return this.me(actor);
  }

  /** FR-07-052: turn member emails on or off; bell items stay either way (FR-07-053). */
  async updateNotificationPreferences(
    actor: Actor,
    input: Partial<NotificationPreferences>,
  ): Promise<Me> {
    if (actor.kind !== 'member') throw new NotFoundException();
    const [user] = await this.db
      .select({ preferences: users.notificationPreferences })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user) throw new NotFoundException();
    const next = notificationPreferencesOf({
      ...notificationPreferencesOf(user.preferences),
      ...input,
    });
    await this.db
      .update(users)
      .set({ notificationPreferences: next, updatedAt: new Date() })
      .where(eq(users.id, actor.userId));
    return this.me(actor);
  }

  /** FRD-01 "Events and audit": the member's own recent account events, newest first. */
  async securityEvents(actor: Actor): Promise<MySecurityEvent[]> {
    if (actor.kind !== 'member') throw new NotFoundException();
    return this.db
      .select({
        id: securityEvents.id,
        type: securityEvents.type,
        ip: securityEvents.ip,
        userAgent: securityEvents.userAgent,
        occurredAt: securityEvents.occurredAt,
      })
      .from(securityEvents)
      .where(eq(securityEvents.userId, actor.userId))
      .orderBy(desc(securityEvents.occurredAt))
      .limit(EVENTS_SHOWN);
  }
}
