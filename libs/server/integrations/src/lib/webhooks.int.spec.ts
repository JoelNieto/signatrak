import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { LookupAddress } from 'node:dns';
import { Webhook } from 'standardwebhooks';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  envelopes,
  inAppNotifications,
  integrationEvents,
  webhookDeliveries,
  webhookSubscriptions,
  type Database,
} from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  EnvelopeSnapshots,
  RuleViolation,
  type ApiClientActor,
  type MemberActor,
  type ServerEnv,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import type { PublicEnvelope } from '@signatrak/shared/domain';
import { AdminNotices } from './admin-notices';
import { WebhookHttp, type Resolve, type WebhookResponse } from './webhook-http';
import { WebhookSender } from './webhook-sender';
import { WebhooksService } from './webhooks.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const env = {
  WEBHOOK_SECRETS_KEY: Buffer.alloc(32, 3).toString('base64'),
  WEB_ORIGIN: 'https://app.signatrak.test',
} as ServerEnv;

/** DNS for the tests: public names resolve to TEST-NET, `rebind.` to a private address. */
const dns: Record<string, string> = {
  'hooks.example.com': '203.0.113.10',
  'other.example.com': '203.0.113.11',
  'metadata.example.com': '169.254.169.254',
  'intranet.example.com': '10.0.0.5',
};
const resolver: Resolve = async (host) => {
  const address = dns[host];
  if (!address) throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
  return [{ address, family: 4 } satisfies LookupAddress];
};

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** Records every POST and answers with the next queued status (default 200). */
class FakeHttp extends WebhookHttp {
  sent: Sent[] = [];
  answers: number[] = [];
  constructor() {
    super(resolver);
  }
  override async post(
    url: string,
    headers: Record<string, string>,
    body: string,
  ): Promise<WebhookResponse> {
    this.sent.push({ url, headers, body });
    const status = this.answers.shift() ?? 200;
    return { status, error: status < 300 ? null : 'boom', durationMs: 5 };
  }
}

class FakeSnapshots extends EnvelopeSnapshots {
  async snapshot(organizationId: string, envelopeId: string): Promise<PublicEnvelope | null> {
    const [row] = await db
      .select()
      .from(envelopes)
      .where(and(eq(envelopes.id, envelopeId), eq(envelopes.organizationId, organizationId)));
    if (!row) return null;
    return {
      object: 'envelope',
      id: row.id,
      livemode: row.livemode,
      title: row.title,
      recipients: [{ object: 'recipient', id: RECIPIENT_ID, name: 'Firmante' }],
    } as unknown as PublicEnvelope;
  }
}

const RECIPIENT_ID = '00000000-0000-4000-8000-0000000000aa';
const emails: { to: string; subject: string }[] = [];
const http = new FakeHttp();
const webhooks = new WebhooksService(db, env, http);
const notices = new AdminNotices(db, env, {
  send: async (m: { to: string; subject: string }) => {
    emails.push({ to: m.to, subject: m.subject });
  },
} as never);
const sender = new WebhookSender(db, webhooks, http, new FakeSnapshots(), notices);
const audit = new AuditService(db);

let org: Tenant;
let other: Tenant;
let owner: MemberActor;
let member: MemberActor;
let key: ApiClientActor;

async function newEnvelope(tenant: Tenant, livemode = true): Promise<string> {
  const [row] = await db
    .insert(envelopes)
    .values({
      organizationId: tenant.organizationId,
      senderId: tenant.owner.id,
      title: 'Contrato',
      livemode,
    })
    .returning({ id: envelopes.id });
  return row.id;
}

/** Rows are queued with the database clock (microseconds); look a second ahead. */
const soon = () => new Date(Date.now() + 1000);

async function deliveriesOf(subscriptionId: string) {
  return db
    .select()
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.subscriptionId, subscriptionId))
    .orderBy(webhookDeliveries.createdAt);
}

beforeAll(async () => {
  org = await createTenant(db, 'Webhooks');
  other = await createTenant(db, 'Otra');
  owner = {
    kind: 'member',
    userId: org.owner.id,
    organizationId: org.organizationId,
    role: 'owner',
  };
  member = {
    kind: 'member',
    userId: org.member.id,
    organizationId: org.organizationId,
    role: 'member',
  };
  key = {
    kind: 'api',
    apiKeyId: '00000000-0000-4000-8000-0000000000bb',
    organizationId: org.organizationId,
    scopes: ['webhooks:manage'],
    mode: 'live',
    sendAsUserId: org.owner.id,
  };
});
beforeEach(() => {
  http.sent = [];
  http.answers = [];
  emails.length = 0;
});
afterAll(() => handle.pool.end());

describe('Webhook subscriptions (FR-08-040, FR-08-041)', () => {
  it('FR-08-041: creating shows a whsec_ secret once and stores it encrypted', async () => {
    const { webhook, secret } = await webhooks.create(owner, {
      url: 'https://hooks.example.com/a',
      events: ['envelope.completed'],
    });
    expect(secret).toMatch(/^whsec_/);
    expect(webhook).toMatchObject({
      status: 'active',
      events: ['envelope.completed'],
      modes: ['test', 'live'],
    });
    const [row] = await db
      .select()
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.id, webhook.id));
    expect(row.signingSecretEncrypted).not.toContain(secret.slice(6));
    const [logged] = await db
      .select()
      .from(integrationEvents)
      .where(
        and(
          eq(integrationEvents.organizationId, org.organizationId),
          eq(integrationEvents.type, 'webhook.created'),
        ),
      );
    expect(logged.actorUserId).toBe(org.owner.id);
    await webhooks.remove(owner, webhook.id);
  });

  it('AC-08-10: URLs that are not HTTPS or reach a private network are refused', async () => {
    const reasons = async (url: string) =>
      webhooks.create(owner, { url }).then(
        () => 'saved',
        (e: RuleViolation) => e.reason,
      );
    expect(await reasons('http://hooks.example.com/a')).toBe('webhookUrlNotHttps');
    expect(await reasons('https://10.0.0.5/a')).toBe('webhookUrlPrivate');
    expect(await reasons('https://metadata.example.com/a')).toBe('webhookUrlPrivate');
    expect(await reasons('https://intranet.example.com/a')).toBe('webhookUrlPrivate');
    expect(await reasons('https://nadie.example.com/a')).toBe('webhookUrlUnresolvable');
    expect(await reasons('https://u:p@hooks.example.com/a')).toBe('webhookUrlCredentials');
  });

  it('FR-08-040: Members cannot manage webhooks; other organizations see not found', async () => {
    await expect(webhooks.list(member)).rejects.toBeInstanceOf(ForbiddenException);
    const { webhook } = await webhooks.create(key, { url: 'https://hooks.example.com/k' });
    const stranger: MemberActor = {
      ...owner,
      userId: other.owner.id,
      organizationId: other.organizationId,
    };
    await expect(webhooks.get(stranger, webhook.id)).rejects.toBeInstanceOf(NotFoundException);
    await webhooks.remove(key, webhook.id);
  });

  it('FR-08-040: up to 10 per organization', async () => {
    const tenant = await createTenant(db, 'Límite');
    const boss: MemberActor = {
      ...owner,
      userId: tenant.owner.id,
      organizationId: tenant.organizationId,
    };
    for (let i = 0; i < 10; i++)
      await webhooks.create(boss, { url: `https://hooks.example.com/${i}` });
    await expect(
      webhooks.create(boss, { url: 'https://hooks.example.com/11' }),
    ).rejects.toMatchObject({
      reason: 'webhookLimit',
    });
  });
});

describe('Webhook delivery (FR-08-042 to FR-08-046)', () => {
  it('FR-08-043: a new envelope queues envelope.created for matching subscriptions and modes only', async () => {
    const all = await webhooks.create(owner, { url: 'https://hooks.example.com/all' });
    const liveOnly = await webhooks.create(owner, {
      url: 'https://hooks.example.com/live',
      modes: ['live'],
    });
    const signedOnly = await webhooks.create(owner, {
      url: 'https://hooks.example.com/signed',
      events: ['recipient.signed'],
    });
    const testEnvelope = await newEnvelope(org, false);
    await newEnvelope(other);

    expect(
      (await deliveriesOf(all.webhook.id)).map((d) => [d.type, d.envelopeId, d.livemode]),
    ).toEqual([['envelope.created', testEnvelope, false]]);
    expect(await deliveriesOf(liveOnly.webhook.id)).toEqual([]);
    expect(await deliveriesOf(signedOnly.webhook.id)).toEqual([]);
    for (const w of [all, liveOnly, signedOnly]) await webhooks.remove(owner, w.webhook.id);
  });

  it('AC-08-08: the sealed audit event sends one signed envelope.completed that verifies', async () => {
    const { webhook, secret } = await webhooks.create(owner, {
      url: 'https://hooks.example.com/done',
      events: ['envelope.completed', 'recipient.signed'],
    });
    const envelopeId = await newEnvelope(org);
    await db.transaction(async (tx) => {
      await audit.record(tx, {
        organizationId: org.organizationId,
        envelopeId,
        type: 'recipient.signed',
        actor: {
          kind: 'signer',
          recipientId: RECIPIENT_ID,
          name: 'Firmante',
          email: 'f@ejemplo.com',
        },
      });
      await audit.record(tx, {
        organizationId: org.organizationId,
        envelopeId,
        type: 'envelope.sealed',
        actor: { kind: 'system' },
      });
    });

    const run = await sender.runDue(soon());
    expect(run.delivered).toBeGreaterThanOrEqual(2);
    const mine = http.sent.filter((s) => s.url === 'https://hooks.example.com/done');
    const bodies = mine.map(
      (s) => new Webhook(secret).verify(s.body, s.headers) as Record<string, unknown>,
    );
    expect(bodies.map((b) => b['type'])).toEqual(['recipient.signed', 'envelope.completed']);
    expect(bodies[0]).toMatchObject({
      livemode: true,
      data: { envelope: { id: envelopeId }, recipient: { id: RECIPIENT_ID } },
    });
    expect(bodies[1]['data']).not.toHaveProperty('recipient');
    expect(mine[1].headers['webhook-id']).toBe(bodies[1]['id']);

    const [sub] = await db
      .select()
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.id, webhook.id));
    expect(sub.lastSuccessAt).not.toBeNull();
    expect((await deliveriesOf(webhook.id)).every((d) => d.status === 'delivered')).toBe(true);
    await webhooks.remove(owner, webhook.id);
  });

  it('AC-08-09: a 500 is retried with the same webhook-id; 3 days of failure disables and tells Admins', async () => {
    const { webhook } = await webhooks.create(owner, { url: 'https://hooks.example.com/down' });
    await newEnvelope(org);
    // A second ahead: PostgreSQL keeps microseconds and Date milliseconds, so a row
    // queued in this same millisecond would otherwise not be due yet.
    const start = new Date(Date.now() + 1000);

    http.answers = [500];
    expect(await sender.runDue(start)).toMatchObject({ failed: 1 });
    let [delivery] = await deliveriesOf(webhook.id);
    expect(delivery).toMatchObject({ status: 'pending', attempts: 1, lastStatus: 500 });
    expect((delivery.nextAttemptAt?.getTime() ?? 0) - start.getTime()).toBeGreaterThanOrEqual(
      59_000,
    );
    const firstId = http.sent[0].headers['webhook-id'];

    // Not due yet: nothing is sent.
    expect(await sender.runDue(start)).toEqual({ delivered: 0, failed: 0 });

    // FR-08-044: the retry a minute later carries the same webhook-id.
    http.answers = [500];
    await sender.runDue(new Date(start.getTime() + 61_000));
    expect(http.sent.map((s) => s.headers['webhook-id'])).toEqual([firstId, firstId]);
    [delivery] = await deliveriesOf(webhook.id);
    expect(delivery).toMatchObject({ status: 'pending', attempts: 2 });

    // Failing for more than 3 days: the next failure disables it.
    await db
      .update(webhookSubscriptions)
      .set({ failingSince: new Date(start.getTime() - 3 * 86_400_000 - 60_000) })
      .where(eq(webhookSubscriptions.id, webhook.id));
    await newEnvelope(org);
    http.answers = [500];
    await sender.runDue(new Date(start.getTime() + 600_000));

    const [sub] = await db
      .select()
      .from(webhookSubscriptions)
      .where(eq(webhookSubscriptions.id, webhook.id));
    expect(sub.status).toBe('disabled');
    expect((await deliveriesOf(webhook.id)).every((d) => d.status === 'failed')).toBe(true);
    const bell = await db
      .select()
      .from(inAppNotifications)
      .where(
        and(
          eq(inAppNotifications.userId, org.owner.id),
          eq(inAppNotifications.kind, 'webhook_disabled'),
        ),
      );
    expect(bell).toHaveLength(1);
    expect(bell[0].params).toEqual({ subject: 'https://hooks.example.com/down' });
    expect(emails).toEqual([{ to: org.owner.email, subject: expect.stringContaining('webhook') }]);

    // FR-08-045: re-enabling re-queues nothing; a delivery can be replayed.
    http.sent = [];
    http.answers = [];
    await webhooks.update(owner, webhook.id, { status: 'active' });
    expect(await sender.runDue(new Date(start.getTime() + 120_000))).toEqual({
      delivered: 0,
      failed: 0,
    });
    const replayed = await webhooks.replay(owner, webhook.id, delivery.id);
    expect(replayed.eventId).toBe(delivery.eventId);
    await sender.runDue(soon());
    expect(http.sent).toHaveLength(1);
    expect(http.sent[0].headers['webhook-id']).toBe(firstId);
    [delivery] = (await deliveriesOf(webhook.id)).filter((d) => d.id === replayed.id);
    expect(delivery.status).toBe('delivered');
    await webhooks.remove(owner, webhook.id);
  });

  it('FR-08-041: after a rotation both secrets verify for 24 hours; ping reaches a disabled webhook', async () => {
    const { webhook, secret: oldSecret } = await webhooks.create(owner, {
      url: 'https://hooks.example.com/rot',
    });
    const { secret: newSecret } = await webhooks.rotateSecret(owner, webhook.id);
    await webhooks.update(owner, webhook.id, { status: 'disabled' });
    await webhooks.sendTest(owner, webhook.id);
    await sender.runDue(soon());
    const ping = http.sent.find((s) => s.url === 'https://hooks.example.com/rot');
    if (!ping) throw new Error('no ping sent');
    for (const s of [oldSecret, newSecret]) {
      expect(new Webhook(s).verify(ping.body, ping.headers)).toMatchObject({
        type: 'ping',
        data: { webhookId: webhook.id },
      });
    }
    await webhooks.remove(owner, webhook.id);
  });

  it('BR-08-07: a name that now resolves to a private address is not contacted', async () => {
    const real = new WebhookHttp(async () => [{ address: '127.0.0.1', family: 4 }]);
    const response = await real.post('https://hooks.example.com/x', {}, '{}', 2_000);
    expect(response).toMatchObject({ status: null, error: 'privateAddress' });
  });
});
