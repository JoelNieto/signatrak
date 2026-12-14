import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { auditEvents, envelopes, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import { AuditService } from './audit.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const audit = new AuditService(db);

let org: Tenant;
beforeAll(async () => {
  org = await createTenant(db, 'Auditoría');
});
afterAll(() => handle.pool.end());

async function envelopeWithEvents(count: number): Promise<string> {
  const [envelope] = await db
    .insert(envelopes)
    .values({ organizationId: org.organizationId, senderId: org.owner.id, title: 'Contrato' })
    .returning();
  for (let i = 0; i < count; i++) {
    await audit.record(db, {
      organizationId: org.organizationId,
      envelopeId: envelope.id,
      type: 'recipient.notified',
      actor: { kind: 'system' },
      payload: { n: i },
    });
  }
  return envelope.id;
}

/** The database's own refusal, under Drizzle's "Failed query" wrapper. */
async function refusal(query: PromiseLike<unknown>): Promise<string> {
  try {
    await query;
  } catch (error) {
    return String((error as { cause?: { message?: string } }).cause?.message ?? error);
  }
  return 'accepted';
}

/** Runs `fn` as the table owner with the append-only trigger off, as a tamper would. */
async function withTriggerOff(fn: () => Promise<unknown>): Promise<void> {
  await db.execute(sql`alter table audit_events disable trigger audit_events_append_only`);
  try {
    await fn();
  } finally {
    await db.execute(sql`alter table audit_events enable trigger audit_events_append_only`);
  }
}

describe('audit trail (FRD-06)', () => {
  it('AC-06-01 / FR-06-002: the database refuses UPDATE and DELETE', async () => {
    const envelopeId = await envelopeWithEvents(1);
    expect(
      await refusal(
        db
          .update(auditEvents)
          .set({ type: 'envelope.voided' })
          .where(eq(auditEvents.envelopeId, envelopeId)),
      ),
    ).toMatch(/append-only/);
    expect(
      await refusal(db.delete(auditEvents).where(eq(auditEvents.envelopeId, envelopeId))),
    ).toMatch(/append-only/);
    expect(await audit.list(org.organizationId, envelopeId)).toHaveLength(1);
  });

  it('AC-06-02 / FR-06-003: concurrent writers form one chain that verifies', async () => {
    const envelopeId = await envelopeWithEvents(0);
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        db.transaction((tx) =>
          audit.record(tx, {
            organizationId: org.organizationId,
            envelopeId,
            type: 'recipient.signed',
            actor: { kind: 'system' },
            payload: { n: i },
          }),
        ),
      ),
    );
    const rows = await audit.list(org.organizationId, envelopeId);
    expect(rows).toHaveLength(8);
    expect(new Set(rows.map((r) => r.previousHash)).size).toBe(8);
    expect(await audit.verify(org.organizationId, envelopeId)).toEqual({ valid: true });
  });

  it('AC-06-03 / FR-06-005: an edited payload breaks the chain at that event', async () => {
    const envelopeId = await envelopeWithEvents(5);
    const rows = await audit.list(org.organizationId, envelopeId);
    await withTriggerOff(() =>
      db
        .update(auditEvents)
        .set({ payload: { n: 99 } })
        .where(eq(auditEvents.id, rows[3].id)),
    );
    expect(await audit.verify(org.organizationId, envelopeId)).toMatchObject({
      valid: false,
      brokenAt: 3,
    });
  });

  it('XR-03: another organization reads no events', async () => {
    const envelopeId = await envelopeWithEvents(2);
    const other = await createTenant(db, 'Otra');
    expect(await audit.list(other.organizationId, envelopeId)).toEqual([]);
  });
});
