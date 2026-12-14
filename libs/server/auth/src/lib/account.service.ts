import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { DATABASE, type Actor } from '@signatrak/server/core';
import { memberships, organizations, users, type Database } from '@signatrak/server/db';
import type { MemberRole } from '@signatrak/shared/domain';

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
}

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
    return {
      ...user,
      organizations: orgs,
      activeOrganizationId: actor.organizationId,
    };
  }
}
