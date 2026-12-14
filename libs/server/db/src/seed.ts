/**
 * Development seed. Idempotent: fixed ids, conflicts ignored.
 * Run: pnpm nx run server-db:db-seed
 * Both users sign in at /iniciar-sesion with DEV_PASSWORD (FRD-01).
 */
import { hashPassword } from 'better-auth/crypto';
import { createDatabase } from './lib/client';
import { accounts, envelopes, memberships, organizations, recipients, users } from './lib/schema';
import type { NewEnvelopeRow, NewRecipientRow } from './lib/types';

const ORG = '00000000-0000-4000-8000-000000000001';
const OWNER = '00000000-0000-4000-8000-000000000101';
const MEMBER = '00000000-0000-4000-8000-000000000102';
const env = (n: number) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;
const rcp = (n: number) => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`;
/** Development only: the seed users' password. */
const DEV_PASSWORD = 'contraseña de desarrollo';
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000);

async function main() {
  const url = process.env['DATABASE_URL'];
  if (!url) throw new Error('DATABASE_URL is not set (copy .env.example to .env)');
  const { db, pool } = createDatabase(url);

  await db
    .insert(organizations)
    .values({ id: ORG, name: 'Inmobiliaria Ejemplo' })
    .onConflictDoNothing();
  await db
    .insert(users)
    .values([
      { id: OWNER, email: 'duena@ejemplo.com', name: 'Ana Duarte', emailVerified: true },
      {
        id: MEMBER,
        email: 'miembro@ejemplo.com',
        name: 'Luis Castillo',
        emailVerified: true,
      },
    ])
    .onConflictDoNothing();
  // Better Auth's credential accounts: accountId is the user id for email + password.
  const password = await hashPassword(DEV_PASSWORD);
  await db
    .insert(accounts)
    .values(
      [OWNER, MEMBER].map((userId) => ({
        userId,
        accountId: userId,
        providerId: 'credential',
        password,
      })),
    )
    .onConflictDoNothing();
  await db
    .insert(memberships)
    .values([
      { organizationId: ORG, userId: OWNER, role: 'owner' },
      { organizationId: ORG, userId: MEMBER, role: 'member' },
    ])
    .onConflictDoNothing();

  const envs: NewEnvelopeRow[] = (
    [
      {
        id: env(1),
        title: 'Contrato de arrendamiento — Apto 4B',
        status: 'draft',
        lastActivityAt: daysAgo(0),
      },
      {
        id: env(2),
        title: 'Contrato de préstamo personal',
        status: 'sent',
        sentAt: daysAgo(2),
        lastActivityAt: daysAgo(2),
      },
      {
        id: env(3),
        title: 'Acuerdo de confidencialidad',
        status: 'viewed',
        sentAt: daysAgo(4),
        lastActivityAt: daysAgo(1),
      },
      {
        id: env(4),
        title: 'Promesa de compraventa — Lote 12',
        status: 'completed',
        sentAt: daysAgo(10),
        completedAt: daysAgo(7),
        lastActivityAt: daysAgo(7),
      },
      {
        id: env(5),
        title: 'Addendum de renovación',
        status: 'declined',
        sentAt: daysAgo(12),
        lastActivityAt: daysAgo(9),
      },
      {
        id: env(6),
        title: 'Carta de intención',
        status: 'expired',
        sentAt: daysAgo(40),
        lastActivityAt: daysAgo(10),
      },
    ] satisfies Omit<NewEnvelopeRow, 'organizationId' | 'senderId'>[]
  ).map((e) => ({ ...e, organizationId: ORG, senderId: OWNER }));
  await db.insert(envelopes).values(envs).onConflictDoNothing();

  const rcps: NewRecipientRow[] = (
    [
      {
        id: rcp(1),
        envelopeId: env(1),
        name: 'María Pérez',
        email: 'maria@cliente.com',
        type: 'signer',
        status: 'pending',
      },
      {
        id: rcp(2),
        envelopeId: env(2),
        name: 'Juan Rodríguez',
        email: 'juan@cliente.com',
        type: 'signer',
        status: 'sent',
      },
      {
        id: rcp(3),
        envelopeId: env(2),
        name: 'Luis Castillo',
        email: 'miembro@ejemplo.com',
        type: 'signer',
        status: 'sent',
      },
      {
        id: rcp(4),
        envelopeId: env(3),
        name: 'Carla Méndez',
        email: 'carla@cliente.com',
        type: 'signer',
        status: 'viewed',
      },
      {
        id: rcp(5),
        envelopeId: env(4),
        name: 'Pedro Gómez',
        email: 'pedro@cliente.com',
        type: 'signer',
        status: 'signed',
      },
      {
        id: rcp(6),
        envelopeId: env(4),
        name: 'Contabilidad',
        email: 'conta@ejemplo.com',
        type: 'cc',
        status: 'pending',
      },
      {
        id: rcp(7),
        envelopeId: env(5),
        name: 'Rosa Vargas',
        email: 'rosa@cliente.com',
        type: 'signer',
        status: 'declined',
        declineReason: 'Cambio de precio',
      },
      {
        id: rcp(8),
        envelopeId: env(6),
        name: 'Tomás Ríos',
        email: 'tomas@cliente.com',
        type: 'signer',
        status: 'sent',
      },
    ] satisfies Omit<NewRecipientRow, 'organizationId'>[]
  ).map((r) => ({ ...r, organizationId: ORG }));
  await db.insert(recipients).values(rcps).onConflictDoNothing();

  await pool.end();
  console.log(`Seeded organization ${ORG} with ${envs.length} envelopes.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
