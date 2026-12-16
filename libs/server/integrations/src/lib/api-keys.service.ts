import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';
import { apiKeys, memberships, users, type Database, type Transaction } from '@signatrak/server/db';
import {
  ApiKeyRejected,
  DATABASE,
  isFreshSession,
  RuleViolation,
  SERVER_ENV,
  StateConflict,
  type Actor,
  type ApiClientActor,
  type MemberActor,
  type ServerEnv,
} from '@signatrak/server/core';
import {
  API_KEY_NAME_MAX,
  API_KEY_PREFIX_LENGTH,
  API_KEY_SECRET_LENGTH,
  API_KEYS_PER_ORGANIZATION,
  apiKeyInputProblem,
  canManageMembers,
  formatApiKey,
  isUuid,
  parseApiKey,
  shouldTouchLastUsed,
  toBase62,
  type ApiKeyMode,
  type ApiScope,
  type MemberRole,
} from '@signatrak/shared/domain';
import { recordIntegrationEvent, type RequestInfo } from './integration-events';

export interface CreateApiKeyInput {
  name: string;
  mode: ApiKeyMode;
  scopes: string[];
  /** D2: defaults to the member creating the key. */
  sendAsUserId?: string | null;
}

export interface ApiKeyView {
  id: string;
  name: string;
  mode: ApiKeyMode;
  prefix: string;
  scopes: ApiScope[];
  sendAs: { userId: string; name: string; active: boolean };
  createdBy: { userId: string; name: string };
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export interface CreatedApiKey {
  key: ApiKeyView;
  /** FR-08-002: the full key, returned once and never stored. */
  secret: string;
}

/** FR-08-006: roles whose members can send envelopes, and so can be a key's send-as member. */
function canSend(role: MemberRole | null | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'member';
}

/**
 * FRD-08 API keys (FR-08-001 to FR-08-007). Owners and Admins manage keys of
 * their organization; `authenticate` turns a presented key into the
 * `ApiClientActor` every service already understands.
 */
@Injectable()
export class ApiKeysService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
  ) {}

  /** FR-08-002: HMAC-SHA256 under the server pepper, hex. */
  hashSecret(secret: string): string {
    return createHmac('sha256', this.env.API_KEY_PEPPER).update(secret).digest('hex');
  }

  /** FR-08-003: newest first, revoked keys included so the list explains past calls. */
  async list(actor: Actor): Promise<ApiKeyView[]> {
    const member = await this.requireManager(this.db, actor);
    return this.views(this.db, member.organizationId);
  }

  /** FR-08-001, FR-08-002, BR-01-07: create a key and return its secret once. */
  async create(
    actor: Actor,
    input: CreateApiKeyInput,
    request: RequestInfo = {},
  ): Promise<CreatedApiKey> {
    const member = this.memberOnly(actor);
    if (!isFreshSession(request.signedInAt)) throw new RuleViolation('freshSessionRequired');
    const problem = apiKeyInputProblem(input);
    if (problem) throw new RuleViolation(problem, { max: API_KEY_NAME_MAX });
    if (input.mode !== 'test' && input.mode !== 'live')
      throw new RuleViolation('apiKeyModeInvalid');

    const prefix = toBase62(randomBytes(6), API_KEY_PREFIX_LENGTH);
    const secret = toBase62(randomBytes(32), API_KEY_SECRET_LENGTH);
    const id = await this.db.transaction(async (tx) => {
      await this.requireManager(tx, member);
      const sendAsUserId = input.sendAsUserId ?? member.userId;
      await this.requireSender(tx, member.organizationId, sendAsUserId);
      const [{ n }] = await tx
        .select({ n: count() })
        .from(apiKeys)
        .where(and(eq(apiKeys.organizationId, member.organizationId), isNull(apiKeys.revokedAt)));
      if (n >= API_KEYS_PER_ORGANIZATION) {
        throw new RuleViolation('apiKeyLimit', { max: API_KEYS_PER_ORGANIZATION });
      }
      const [row] = await tx
        .insert(apiKeys)
        .values({
          organizationId: member.organizationId,
          name: input.name.trim(),
          mode: input.mode,
          prefix,
          secretHash: this.hashSecret(secret),
          scopes: [...input.scopes],
          sendAsUserId,
          createdBy: member.userId,
        })
        .returning({ id: apiKeys.id });
      await recordIntegrationEvent(tx, {
        organizationId: member.organizationId,
        type: 'api_key.created',
        actorUserId: member.userId,
        request,
        payload: {
          apiKeyId: row.id,
          name: input.name.trim(),
          mode: input.mode,
          prefix,
          scopes: input.scopes,
          sendAsUserId,
        },
      });
      return row.id;
    });
    const key = (await this.views(this.db, member.organizationId)).find((k) => k.id === id);
    if (!key) throw new NotFoundException();
    return { key, secret: formatApiKey({ mode: input.mode, prefix, secret }) };
  }

  /** FR-08-004: rename only; scopes never change on an existing key. */
  async rename(
    actor: Actor,
    apiKeyId: string,
    name: string,
    request: RequestInfo = {},
  ): Promise<ApiKeyView> {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > API_KEY_NAME_MAX) {
      throw new RuleViolation('apiKeyNameInvalid', { max: API_KEY_NAME_MAX });
    }
    return this.change(actor, apiKeyId, request, async (tx, member, row) => {
      if (row.revokedAt) throw new StateConflict('apiKeyRevoked');
      await tx.update(apiKeys).set({ name: trimmed }).where(eq(apiKeys.id, row.id));
      return {
        type: 'api_key.renamed' as const,
        payload: { apiKeyId: row.id, name: trimmed, from: row.name },
      };
    });
  }

  /** FR-08-006: pick another send-as member, e.g. after the previous one left. */
  async changeSendAs(
    actor: Actor,
    apiKeyId: string,
    userId: string,
    request: RequestInfo = {},
  ): Promise<ApiKeyView> {
    return this.change(actor, apiKeyId, request, async (tx, member, row) => {
      if (row.revokedAt) throw new StateConflict('apiKeyRevoked');
      await this.requireSender(tx, member.organizationId, userId);
      await tx
        .update(apiKeys)
        .set({ sendAsUserId: userId, senderInactiveNotifiedAt: null })
        .where(eq(apiKeys.id, row.id));
      return {
        type: 'api_key.send_as_changed' as const,
        payload: { apiKeyId: row.id, name: row.name, from: row.sendAsUserId, to: userId },
      };
    });
  }

  /** FR-08-004: takes effect on the key's next request. Revoking twice is a no-op. */
  async revoke(actor: Actor, apiKeyId: string, request: RequestInfo = {}): Promise<ApiKeyView> {
    return this.change(actor, apiKeyId, request, async (tx, member, row) => {
      if (row.revokedAt) return null;
      await tx.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, row.id));
      return { type: 'api_key.revoked' as const, payload: { apiKeyId: row.id, name: row.name } };
    });
  }

  /**
   * FR-08-002, FR-08-004, FR-08-006: the actor for a presented key. Any
   * malformed, unknown or revoked key is `invalidApiKey`, compared in constant
   * time; a key whose send-as member can no longer send is `keySenderInactive`.
   */
  async authenticate(presented: string, now = new Date()): Promise<ApiClientActor> {
    const parsed = parseApiKey(presented);
    if (!parsed) throw new ApiKeyRejected();
    const [row] = await this.db
      .select({
        id: apiKeys.id,
        organizationId: apiKeys.organizationId,
        mode: apiKeys.mode,
        secretHash: apiKeys.secretHash,
        scopes: apiKeys.scopes,
        sendAsUserId: apiKeys.sendAsUserId,
        revokedAt: apiKeys.revokedAt,
        lastUsedAt: apiKeys.lastUsedAt,
        senderRole: memberships.role,
      })
      .from(apiKeys)
      .leftJoin(
        memberships,
        and(
          eq(memberships.organizationId, apiKeys.organizationId),
          eq(memberships.userId, apiKeys.sendAsUserId),
        ),
      )
      .where(eq(apiKeys.prefix, parsed.prefix));
    const expected = Buffer.from(row?.secretHash ?? '0'.repeat(64), 'hex');
    const given = Buffer.from(this.hashSecret(parsed.secret), 'hex');
    const matches = expected.length === given.length && timingSafeEqual(expected, given);
    if (!row || !matches || row.revokedAt || row.mode !== parsed.mode) throw new ApiKeyRejected();
    if (!canSend(row.senderRole)) throw new ApiKeyRejected('keySenderInactive');
    if (shouldTouchLastUsed(row.lastUsedAt, now)) {
      await this.db.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, row.id));
    }
    return {
      kind: 'api',
      apiKeyId: row.id,
      organizationId: row.organizationId,
      scopes: row.scopes,
      mode: row.mode,
      sendAsUserId: row.sendAsUserId,
    };
  }

  /** A description of the key for `GET /v1/me` (no secret). */
  async describe(actor: ApiClientActor): Promise<ApiKeyView> {
    const key = (await this.views(this.db, actor.organizationId)).find(
      (k) => k.id === actor.apiKeyId,
    );
    if (!key) throw new NotFoundException();
    return key;
  }

  private async change(
    actor: Actor,
    apiKeyId: string,
    request: RequestInfo,
    apply: (
      tx: Transaction,
      member: MemberActor,
      row: typeof apiKeys.$inferSelect,
    ) => Promise<{
      type: 'api_key.renamed' | 'api_key.send_as_changed' | 'api_key.revoked';
      payload: Record<string, unknown>;
    } | null>,
  ): Promise<ApiKeyView> {
    const member = this.memberOnly(actor);
    if (!isUuid(apiKeyId)) throw new NotFoundException();
    await this.db.transaction(async (tx) => {
      await this.requireManager(tx, member);
      const [row] = await tx
        .select()
        .from(apiKeys)
        .where(and(eq(apiKeys.id, apiKeyId), eq(apiKeys.organizationId, member.organizationId)))
        .for('update');
      if (!row) throw new NotFoundException();
      const event = await apply(tx, member, row);
      if (event) {
        await recordIntegrationEvent(tx, {
          organizationId: member.organizationId,
          type: event.type,
          actorUserId: member.userId,
          request,
          payload: event.payload,
        });
      }
    });
    const key = (await this.views(this.db, member.organizationId)).find((k) => k.id === apiKeyId);
    if (!key) throw new NotFoundException();
    return key;
  }

  private memberOnly(actor: Actor): MemberActor {
    // Keys never manage keys (FR-08-001): API clients see this as not found.
    if (actor.kind !== 'member') throw new NotFoundException();
    return actor;
  }

  /** FR-08-001: Owners and Admins only, re-read from the database. */
  private async requireManager(db: Database | Transaction, actor: Actor): Promise<MemberActor> {
    const member = this.memberOnly(actor);
    const [row] = await db
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, member.organizationId),
          eq(memberships.userId, member.userId),
        ),
      );
    if (!row) throw new NotFoundException();
    if (!canManageMembers(row.role)) throw new ForbiddenException();
    return member;
  }

  /** FR-08-006: the send-as member must belong to the organization and be able to send. */
  private async requireSender(tx: Transaction, organizationId: string, userId: string) {
    if (!isUuid(userId)) throw new RuleViolation('apiKeySenderInvalid');
    const [row] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.organizationId, organizationId), eq(memberships.userId, userId)));
    if (!row || !canSend(row.role)) throw new RuleViolation('apiKeySenderInvalid');
  }

  private async views(db: Database | Transaction, organizationId: string): Promise<ApiKeyView[]> {
    const sender = users;
    const rows = await db
      .select({
        key: apiKeys,
        senderName: sender.name,
        senderRole: memberships.role,
      })
      .from(apiKeys)
      .innerJoin(sender, eq(sender.id, apiKeys.sendAsUserId))
      .leftJoin(
        memberships,
        and(
          eq(memberships.organizationId, apiKeys.organizationId),
          eq(memberships.userId, apiKeys.sendAsUserId),
        ),
      )
      .where(eq(apiKeys.organizationId, organizationId))
      .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id));
    const creatorIds = [...new Set(rows.map((r) => r.key.createdBy))];
    const creators = new Map<string, string>();
    if (creatorIds.length > 0) {
      const found = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, creatorIds));
      for (const u of found) creators.set(u.id, u.name);
    }
    return rows.map(({ key, senderName, senderRole }) => ({
      id: key.id,
      name: key.name,
      mode: key.mode,
      prefix: key.prefix,
      scopes: key.scopes as ApiScope[],
      sendAs: { userId: key.sendAsUserId, name: senderName, active: canSend(senderRole) },
      createdBy: { userId: key.createdBy, name: creators.get(key.createdBy) ?? '' },
      createdAt: key.createdAt,
      lastUsedAt: key.lastUsedAt,
      revokedAt: key.revokedAt,
    }));
  }
}
