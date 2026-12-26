import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createCanvas } from '@napi-rs/canvas';
import type { Actor, MemberActor, StorageService } from '@signatrak/server/core';
import { users, type Database } from '@signatrak/server/db';
import { connectTestDatabase, createTenant, type Tenant } from '@signatrak/server/db/testing';
import { SavedSignatureService } from './saved-signature.service';

const handle = connectTestDatabase();
const db: Database = handle.db;
const stored = new Map<string, Uint8Array>();
const storage = {
  putObject: async (key: string, bytes: Uint8Array) => void stored.set(key, bytes),
  deleteObjects: async (keys: readonly string[]) => keys.forEach((k) => stored.delete(k)),
  presignDownload: async (key: string) => `https://storage.test/${key}`,
} as unknown as StorageService;
const service = new SavedSignatureService(db, storage);

let org: Tenant;
let image: Buffer;
const actor = (who: 'member' | 'otherMember'): MemberActor => ({
  kind: 'member',
  userId: org[who].id,
  organizationId: org.organizationId,
  role: 'member',
});
const keysOf = (userId: string) => [...stored.keys()].filter((k) => k.includes(userId));

beforeAll(async () => {
  org = await createTenant(db, 'Acme');
  const canvas = createCanvas(300, 100);
  canvas.getContext('2d').fillRect(20, 40, 260, 4);
  image = await canvas.encode('jpeg');
});
afterAll(() => handle.pool.end());

describe('saved signature (FR-01-051)', () => {
  it('keeps one signature and one set of initials, replaces and deletes them', async () => {
    const me = actor('member');
    expect(await service.list(me)).toEqual({ signature: null, initials: null });

    // Both at once: neither save loses the other.
    await Promise.all([
      service.save(me, 'signature', { method: 'draw', image }),
      service.save(me, 'initials', { method: 'type', image, font: 'caveat', typedText: ' LG ' }),
    ]);
    const both = await service.list(me);
    expect(both).toMatchObject({ signature: { method: 'draw' }, initials: { method: 'type' } });
    expect(keysOf(me.userId)).toHaveLength(2);
    // BR-04-08: stored as PNG.
    expect([...(stored.get(keysOf(me.userId)[0]) ?? []).slice(0, 4)]).toEqual([137, 80, 78, 71]);
    const [row] = await db.select().from(users).where(eq(users.id, me.userId));
    expect(row.savedSignature?.initials).toMatchObject({ font: 'caveat', typedText: 'LG' });

    const replaced = await service.save(me, 'signature', { method: 'upload', image });
    expect(replaced.signature?.method).toBe('upload');
    expect(replaced.signature?.imageUrl).not.toBe(both.signature?.imageUrl);
    expect(keysOf(me.userId)).toHaveLength(2);

    const left = await service.remove(me, 'signature');
    expect(left).toMatchObject({ signature: null, initials: { method: 'type' } });
    expect(keysOf(me.userId)).toHaveLength(1);
  });

  it('BR-04-08: refuses what the ceremony refuses, and stores nothing', async () => {
    const me = actor('otherMember');
    const gif = new TextEncoder().encode('GIF89a');
    await expect(
      service.save(me, 'signature', { method: 'upload', image: gif }),
    ).rejects.toMatchObject({ reason: 'signatureInvalidType' });
    // A PNG header on bytes that are not an image.
    const broken = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    await expect(
      service.save(me, 'signature', { method: 'upload', image: broken }),
    ).rejects.toMatchObject({ reason: 'signatureInvalidType' });
    expect(keysOf(me.userId)).toHaveLength(0);
  });

  it("only ever touches the actor's own, and API clients have none", async () => {
    await service.save(actor('member'), 'signature', { method: 'draw', image });
    expect(await service.list(actor('otherMember'))).toEqual({ signature: null, initials: null });
    const client = { kind: 'api_client', organizationId: org.organizationId } as unknown as Actor;
    await expect(service.list(client)).rejects.toMatchObject({ status: 404 });
  });
});
