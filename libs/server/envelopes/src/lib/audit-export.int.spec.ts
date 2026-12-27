import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { envelopes, recipients, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import type { Actor } from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { AuditExportService } from './audit-export.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const audit = new AuditService(db);
const service = new AuditExportService(db, audit);
let org: Tenant;

beforeAll(async () => {
  org = await createTenant(db, 'Auditoría');
});
afterAll(() => handle.pool.end());

function actor(tenant: Tenant, who: 'owner' | 'member'): Actor {
  return {
    kind: 'member',
    userId: tenant[who].id,
    organizationId: tenant.organizationId,
    role: who,
  };
}

/** Sent by the owner to the organization's member, who then declines. */
async function declinedEnvelope() {
  const scope = { organizationId: org.organizationId };
  const [envelope] = await db
    .insert(envelopes)
    .values({ ...scope, senderId: org.owner.id, title: 'Contrato 1/2', status: 'declined' })
    .returning();
  const [signer] = await db
    .insert(recipients)
    .values({
      ...scope,
      envelopeId: envelope.id,
      type: 'signer',
      name: 'Luis Gómez',
      email: org.member.email,
      userId: org.member.id,
      status: 'declined',
      sentAt: new Date(),
    })
    .returning();
  const event = { ...scope, envelopeId: envelope.id };
  await audit.record(db, {
    ...event,
    type: 'recipient.notified',
    actor: { kind: 'system' },
    payload: { recipientId: signer.id },
  });
  await audit.record(db, {
    ...event,
    type: 'recipient.declined',
    actor: { kind: 'signer', recipientId: signer.id, name: 'Luis Gómez', email: signer.email },
    ip: '200.1.2.3',
    userAgent: '=HYPERLINK("http://malo.test")',
    payload: { recipientId: signer.id, reason: 'Precio, y plazo' },
  });
  return envelope;
}

describe('audit trail as CSV (FR-06-006)', () => {
  it('lists every event oldest first, with who, when, from where and the hash chain', async () => {
    const envelope = await declinedEnvelope();
    const { fileName, csv } = await service.csv(actor(org, 'owner'), envelope.id);
    expect(fileName).toBe('Contrato 12 (auditoría).csv');

    const [header, first, second, end] = csv.split('\r\n');
    expect(header).toContain('Fecha (Panamá)');
    expect(first).toMatch(/^1,/);
    expect(first).toContain('Solicitud de firma enviada,recipient.notified,SignaTrak,,Luis Gómez');
    expect(second).toContain(`Firma rechazada,recipient.declined,Luis Gómez,${org.member.email}`);
    expect(second).toContain('200.1.2.3');
    expect(second).toContain('""reason"":""Precio, y plazo""');
    // What a signer's browser sends never runs as a formula.
    expect(second).toContain(`"'=HYPERLINK(""http://malo.test"")"`);
    expect(end).toBe('');

    const [a, b] = await audit.list(org.organizationId, envelope.id);
    expect(first).toContain(a.occurredAt.toISOString());
    expect(first.endsWith(`,,${a.hash}`)).toBe(true);
    expect(second.endsWith(`,${a.hash},${b.hash}`)).toBe(true);
  });

  it('XR-04: a member who can see the envelope but not manage it is refused', async () => {
    const envelope = await declinedEnvelope();
    await expect(service.csv(actor(org, 'member'), envelope.id)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('XR-03: another organization gets not found, like an unknown id', async () => {
    const envelope = await declinedEnvelope();
    const other = await createTenant(db, 'Otra');
    for (const id of [envelope.id, 'no-es-un-id']) {
      await expect(service.csv(actor(other, 'owner'), id)).rejects.toMatchObject({ status: 404 });
    }
  });
});
