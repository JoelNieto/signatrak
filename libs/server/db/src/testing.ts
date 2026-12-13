import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { createDatabase, type Database, type DatabaseHandle } from './lib/client';
import { memberships, organizations, users } from './lib/schema';

/**
 * Helpers for integration tests that run against a real PostgreSQL. Not for
 * production code: import from `@signatrak/server/db/testing` in specs only.
 */

export const DEFAULT_TEST_ADMIN_URL = 'postgres://signatrak:signatrak@localhost:5432/signatrak';

export interface TestDatabase {
  url: string;
  drop(): Promise<void>;
}

/** Creates an empty database next to `adminUrl`'s and applies every migration. */
export async function createTestDatabase(
  adminUrl: string,
  migrationsFolder: string,
): Promise<TestDatabase> {
  const name = `signatrak_test_${randomBytes(6).toString('hex')}`;
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  await migrate(drizzle(client), { migrationsFolder });
  await client.end();

  return {
    url: url.toString(),
    async drop() {
      const c = new Client({ connectionString: adminUrl });
      await c.connect();
      await c.query(`drop database if exists ${name} with (force)`);
      await c.end();
    },
  };
}

export interface Tenant {
  organizationId: string;
  owner: { id: string; name: string; email: string };
  member: { id: string; name: string; email: string };
  otherMember: { id: string; name: string; email: string };
}

let counter = 0;

/** A fresh organization with an owner and two members; unique per call so tests stay independent. */
export async function createTenant(db: Database, label = 'Org'): Promise<Tenant> {
  // Random part: parallel test workers each have their own counter.
  const n = `${Date.now().toString(36)}${(counter++).toString(36)}${randomBytes(3).toString('hex')}`;
  const [org] = await db
    .insert(organizations)
    .values({ name: `${label} ${n}` })
    .returning();
  const people = await db
    .insert(users)
    .values([
      { name: 'Ana Dueña', email: `duena-${n}@ejemplo.com` },
      { name: 'Luis Miembro', email: `miembro-${n}@ejemplo.com` },
      { name: 'Rosa Otra', email: `otra-${n}@ejemplo.com` },
    ])
    .returning();
  await db.insert(memberships).values([
    { organizationId: org.id, userId: people[0].id, role: 'owner' },
    { organizationId: org.id, userId: people[1].id, role: 'member' },
    { organizationId: org.id, userId: people[2].id, role: 'member' },
  ]);
  const pick = (u: (typeof people)[number]) => ({ id: u.id, name: u.name, email: u.email });
  return {
    organizationId: org.id,
    owner: pick(people[0]),
    member: pick(people[1]),
    otherMember: pick(people[2]),
  };
}

export function connectTestDatabase(): DatabaseHandle {
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) throw new Error('TEST_DATABASE_URL is not set; run through the integration target');
  return createDatabase(url);
}
