import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { apiKeys, integrationEvents, memberships, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import {
  ApiKeyRejected,
  RuleViolation,
  type MemberActor,
  type ServerEnv,
} from '@signatrak/server/core';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApiKeysService } from './api-keys.service';
import { IdempotencyService } from './idempotency';
import { ApiRateLimiter } from './rate-limiter';
import { listIntegrationEvents } from './integration-events';

const handle = connectTestDatabase();
const db: Database = handle.db;
const env = { API_KEY_PEPPER: 'x'.repeat(40) } as ServerEnv;
const keys = new ApiKeysService(db, env);
const fresh = { signedInAt: new Date(), ip: '203.0.113.9' };

let org: Tenant;
let other: Tenant;
let owner: MemberActor;
let member: MemberActor;

beforeAll(async () => {
  org = await createTenant(db, 'Claves');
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
});
afterAll(() => handle.pool.end());

describe('API keys (FR-08-001 to FR-08-007)', () => {
  it('FR-08-001, FR-08-002: an Owner creates a key and sees the secret once', async () => {
    const { key, secret } = await keys.create(
      owner,
      { name: 'RR. HH.', mode: 'live', scopes: ['envelopes:read'] },
      fresh,
    );
    expect(secret).toMatch(new RegExp(`^stk_live_${key.prefix}_[0-9A-Za-z]{43}$`));
    expect(key).toMatchObject({
      name: 'RR. HH.',
      mode: 'live',
      scopes: ['envelopes:read'],
      sendAs: { userId: org.owner.id, active: true },
      createdBy: { userId: org.owner.id },
      revokedAt: null,
    });
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, key.id));
    expect(row.secretHash).not.toContain(secret.split('_').pop());
    expect(row.secretHash).toBe(keys.hashSecret(secret.split('_').pop() ?? ''));
  });

  it('BR-01-07: creating a key needs a fresh session', async () => {
    await expect(
      keys.create(
        owner,
        { name: 'Vieja', mode: 'live', scopes: ['envelopes:read'] },
        { signedInAt: new Date(Date.now() - 11 * 60_000) },
      ),
    ).rejects.toMatchObject({ reason: 'freshSessionRequired' });
  });

  it('FR-08-001: Members cannot manage keys', async () => {
    await expect(keys.list(member)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      keys.create(member, { name: 'X', mode: 'live', scopes: ['envelopes:read'] }, fresh),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('D3: a key needs at least one known scope', async () => {
    await expect(
      keys.create(owner, { name: 'Sin permisos', mode: 'live', scopes: [] }, fresh),
    ).rejects.toBeInstanceOf(RuleViolation);
  });

  it('FR-08-002: authenticate returns an API actor scoped to the key', async () => {
    const { key, secret } = await keys.create(
      owner,
      {
        name: 'Pruebas',
        mode: 'test',
        scopes: ['templates:read', 'envelopes:write'],
        sendAsUserId: org.member.id,
      },
      fresh,
    );
    const actor = await keys.authenticate(secret);
    expect(actor).toEqual({
      kind: 'api',
      apiKeyId: key.id,
      organizationId: org.organizationId,
      scopes: ['templates:read', 'envelopes:write'],
      mode: 'test',
      sendAsUserId: org.member.id,
    });
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, key.id));
    expect(row.lastUsedAt).not.toBeNull();
  });

  it('FR-08-002: a wrong secret, wrong mode or garbage is invalidApiKey', async () => {
    const { secret } = await keys.create(
      owner,
      { name: 'Otra', mode: 'live', scopes: ['envelopes:read'] },
      fresh,
    );
    const tampered = secret.slice(0, -1) + (secret.endsWith('a') ? 'b' : 'a');
    await expect(keys.authenticate(tampered)).rejects.toMatchObject({ reason: 'invalidApiKey' });
    await expect(
      keys.authenticate(secret.replace('stk_live_', 'stk_test_')),
    ).rejects.toBeInstanceOf(ApiKeyRejected);
    await expect(keys.authenticate('nope')).rejects.toBeInstanceOf(ApiKeyRejected);
  });

  it('AC-08-07 / FR-08-004: a revoked key is refused on its next request', async () => {
    const { key, secret } = await keys.create(
      owner,
      { name: 'Revocar', mode: 'live', scopes: ['envelopes:read'] },
      fresh,
    );
    await keys.authenticate(secret);
    const revoked = await keys.revoke(owner, key.id, fresh);
    expect(revoked.revokedAt).not.toBeNull();
    await expect(keys.authenticate(secret)).rejects.toMatchObject({ reason: 'invalidApiKey' });
    await expect(keys.rename(owner, key.id, 'Nuevo')).rejects.toMatchObject({
      reason: 'apiKeyRevoked',
    });
  });

  it('FR-08-006: a key whose send-as member left stops until another is picked', async () => {
    const t = await createTenant(db, 'Salida');
    const boss: MemberActor = {
      kind: 'member',
      userId: t.owner.id,
      organizationId: t.organizationId,
      role: 'owner',
    };
    const { key, secret } = await keys.create(
      boss,
      { name: 'Luis', mode: 'live', scopes: ['envelopes:read'], sendAsUserId: t.member.id },
      fresh,
    );
    await db.delete(memberships).where(eq(memberships.userId, t.member.id));
    await expect(keys.authenticate(secret)).rejects.toMatchObject({ reason: 'keySenderInactive' });
    expect((await keys.list(boss)).find((k) => k.id === key.id)?.sendAs.active).toBe(false);
    await keys.changeSendAs(boss, key.id, t.otherMember.id, fresh);
    await expect(keys.authenticate(secret)).resolves.toMatchObject({
      sendAsUserId: t.otherMember.id,
    });
  });

  it('FR-08-006: the send-as member must belong to the organization', async () => {
    await expect(
      keys.create(
        owner,
        { name: 'Ajena', mode: 'live', scopes: ['envelopes:read'], sendAsUserId: other.owner.id },
        fresh,
      ),
    ).rejects.toMatchObject({ reason: 'apiKeySenderInvalid' });
  });

  it('XR-03: another organization cannot see or revoke the keys', async () => {
    const outsider: MemberActor = {
      kind: 'member',
      userId: other.owner.id,
      organizationId: other.organizationId,
      role: 'owner',
    };
    const [mine] = await keys.list(owner);
    expect(await keys.list(outsider)).toEqual([]);
    await expect(keys.revoke(outsider, mine.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('BR-08-08: every change is in the integration log, newest first', async () => {
    const events = await listIntegrationEvents(db, org.organizationId);
    expect(events.map((e) => e.type)).toContain('api_key.created');
    expect(events.map((e) => e.type)).toContain('api_key.revoked');
    expect(events[0].actorName).toBe(org.owner.name);
    expect(events.every((e) => e.ip === '203.0.113.9' || e.ip === null)).toBe(true);
    const [one] = await db.select().from(integrationEvents).limit(1);
    await expect(
      db.update(integrationEvents).set({ type: 'x' }).where(eq(integrationEvents.id, one.id)),
    ).rejects.toThrow();
  });
});

describe('rate limits (FR-08-065)', () => {
  it('AC-08-11: the 121st request in a minute is over the limit', async () => {
    const { secret } = await keys.create(
      owner,
      { name: 'Límite', mode: 'live', scopes: ['envelopes:read'] },
      fresh,
    );
    const actor = await keys.authenticate(secret);
    const limiter = new ApiRateLimiter(db);
    const now = new Date('2026-12-16T12:00:10Z');
    let last = await limiter.hit(actor, 'requests', now);
    for (let i = 1; i < 121; i++) last = await limiter.hit(actor, 'requests', now);
    expect(last).toMatchObject({ limit: 120, remaining: 0, exceeded: true, resetSeconds: 50 });
    const next = await limiter.hit(actor, 'requests', new Date('2026-12-16T12:01:00Z'));
    expect(next.exceeded).toBe(false);
    expect(await limiter.cleanup(new Date('2026-12-16T14:00:00Z'))).toBeGreaterThanOrEqual(2);
  });

  it('D10: test keys may create 10 envelopes a minute', async () => {
    const { secret } = await keys.create(
      owner,
      { name: 'Prueba límite', mode: 'test', scopes: ['envelopes:write'] },
      fresh,
    );
    const actor = await keys.authenticate(secret);
    const limiter = new ApiRateLimiter(db);
    const now = new Date('2026-12-16T12:00:00Z');
    for (let i = 0; i < 10; i++) await limiter.hit(actor, 'creations', now);
    expect((await limiter.hit(actor, 'creations', now)).exceeded).toBe(true);
  });
});

describe('Idempotency-Key (FR-08-064)', () => {
  it('AC-08-02: a repeat replays the stored response; another body is refused', async () => {
    const { key, secret } = await keys.create(
      owner,
      { name: 'Idempotencia', mode: 'live', scopes: ['envelopes:write'] },
      fresh,
    );
    await keys.authenticate(secret);
    const store = new IdempotencyService(db);
    const req = {
      apiKeyId: key.id,
      organizationId: org.organizationId,
      key: 'pedido-1',
      method: 'POST',
      path: '/v1/envelopes',
      body: { templateId: 't', recipients: [{ role: 'cliente' }] },
    };
    const first = await store.claim(req);
    expect(first.kind).toBe('proceed');
    await expect(store.claim(req)).rejects.toMatchObject({
      reason: 'idempotencyRequestInProgress',
    });
    if (first.kind === 'proceed') await store.complete(first.rowId, 201, { id: 'e1' });
    await expect(
      store.claim({ ...req, body: { recipients: [{ role: 'cliente' }], templateId: 't' } }),
    ).resolves.toEqual({
      kind: 'replay',
      status: 201,
      body: { id: 'e1' },
    });
    await expect(store.claim({ ...req, body: { templateId: 'otra' } })).rejects.toMatchObject({
      reason: 'idempotencyKeyReused',
    });
  });

  it('a failed first attempt frees the key; expired keys start over', async () => {
    const [k] = await keys.list(owner);
    const store = new IdempotencyService(db);
    const req = {
      apiKeyId: k.id,
      organizationId: org.organizationId,
      key: 'pedido-2',
      method: 'POST',
      path: '/v1/envelopes',
      body: {},
    };
    const first = await store.claim(req);
    if (first.kind === 'proceed') await store.release(first.rowId);
    const again = await store.claim(req);
    expect(again.kind).toBe('proceed');
    if (again.kind === 'proceed') await store.complete(again.rowId, 201, { ok: true });
    const later = new Date(Date.now() + 25 * 3_600_000);
    expect((await store.claim(req, later)).kind).toBe('proceed');
    await expect(store.claim({ ...req, key: 'con espacio' })).rejects.toMatchObject({
      reason: 'idempotencyKeyInvalid',
    });
  });
});
