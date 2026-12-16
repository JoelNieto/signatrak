import { createHash } from 'node:crypto';
import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import { and, eq, lt } from 'drizzle-orm';
import { from, lastValueFrom, Observable, of } from 'rxjs';
import { idempotencyKeys, type Database } from '@signatrak/server/db';
import {
  DATABASE,
  RuleViolation,
  StateConflict,
  type Actor,
  type ApiClientActor,
} from '@signatrak/server/core';
import { IDEMPOTENCY_TTL_MS, isValidIdempotencyKey } from '@signatrak/shared/domain';

/** How long a first request holds its key before a repeat may take over (a crashed worker). */
const LOCK_MS = 60_000;

export interface IdempotentRequest {
  apiKeyId: string;
  organizationId: string;
  key: string;
  method: string;
  path: string;
  body: unknown;
}

export type IdempotencyClaim =
  { kind: 'proceed'; rowId: string } | { kind: 'replay'; status: number; body: unknown };

/** Same body, same hash: key order in JSON does not matter. */
export function requestHash(method: string, path: string, body: unknown): string {
  const canonical = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canonical)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v as object)
              .sort()
              .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
          )
        : v;
  return createHash('sha256')
    .update(`${method.toUpperCase()} ${path}\n${JSON.stringify(canonical(body ?? null))}`)
    .digest('hex');
}

/**
 * FR-08-064: stored responses for `Idempotency-Key`, per API key, for 24
 * hours. Only successful responses are stored; a failed first attempt frees
 * the key so the client can retry it.
 */
@Injectable()
export class IdempotencyService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async claim(req: IdempotentRequest, now = new Date()): Promise<IdempotencyClaim> {
    if (!isValidIdempotencyKey(req.key)) throw new RuleViolation('idempotencyKeyInvalid');
    const hash = requestHash(req.method, req.path, req.body);
    for (let attempt = 0; attempt < 2; attempt++) {
      const [inserted] = await this.db
        .insert(idempotencyKeys)
        .values({
          organizationId: req.organizationId,
          apiKeyId: req.apiKeyId,
          key: req.key,
          method: req.method.toUpperCase(),
          path: req.path,
          requestHash: hash,
          lockedUntil: new Date(now.getTime() + LOCK_MS),
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        })
        .onConflictDoNothing()
        .returning({ id: idempotencyKeys.id });
      if (inserted) return { kind: 'proceed', rowId: inserted.id };

      const [row] = await this.db
        .select()
        .from(idempotencyKeys)
        .where(and(eq(idempotencyKeys.apiKeyId, req.apiKeyId), eq(idempotencyKeys.key, req.key)));
      if (!row) continue;
      if (row.expiresAt <= now) {
        await this.db.delete(idempotencyKeys).where(eq(idempotencyKeys.id, row.id));
        continue;
      }
      if (row.requestHash !== hash) throw new RuleViolation('idempotencyKeyReused');
      if (row.responseStatus != null) {
        return { kind: 'replay', status: row.responseStatus, body: row.responseBody };
      }
      if (row.lockedUntil && row.lockedUntil > now) {
        throw new StateConflict('idempotencyRequestInProgress');
      }
      // The first attempt died without answering: this repeat takes it over.
      const [taken] = await this.db
        .update(idempotencyKeys)
        .set({ lockedUntil: new Date(now.getTime() + LOCK_MS) })
        .where(and(eq(idempotencyKeys.id, row.id), lt(idempotencyKeys.lockedUntil, now)))
        .returning({ id: idempotencyKeys.id });
      if (taken) return { kind: 'proceed', rowId: taken.id };
      throw new StateConflict('idempotencyRequestInProgress');
    }
    throw new StateConflict('idempotencyRequestInProgress');
  }

  async complete(rowId: string, status: number, body: unknown): Promise<void> {
    await this.db
      .update(idempotencyKeys)
      .set({ responseStatus: status, responseBody: (body ?? null) as object, lockedUntil: null })
      .where(eq(idempotencyKeys.id, rowId));
  }

  async release(rowId: string): Promise<void> {
    await this.db.delete(idempotencyKeys).where(eq(idempotencyKeys.id, rowId));
  }

  async cleanup(now = new Date()): Promise<number> {
    const done = await this.db
      .delete(idempotencyKeys)
      .where(lt(idempotencyKeys.expiresAt, now))
      .returning({ id: idempotencyKeys.id });
    return done.length;
  }
}

interface HttpRequest {
  method: string;
  originalUrl?: string;
  url: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
  actor?: Actor;
}

interface HttpResponse {
  statusCode: number;
  status(code: number): unknown;
  setHeader(name: string, value: string): unknown;
}

/**
 * FR-08-064 on every POST of the public API: replays a stored response, or
 * runs the handler and stores what it returned. Use after `ApiKeyGuard`.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(private readonly store: IdempotencyService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<HttpRequest>();
    const res = context.switchToHttp().getResponse<HttpResponse>();
    const raw = req.headers['idempotency-key'];
    const key = Array.isArray(raw) ? raw[0] : raw;
    const actor = req.actor;
    if (req.method.toUpperCase() !== 'POST' || key === undefined || actor?.kind !== 'api') {
      return next.handle();
    }
    return from(this.run(actor, key, req, res, next));
  }

  private async run(
    actor: ApiClientActor,
    key: string,
    req: HttpRequest,
    res: HttpResponse,
    next: CallHandler,
  ): Promise<unknown> {
    const path = (req.originalUrl ?? req.url).split('?')[0];
    const claim = await this.store.claim({
      apiKeyId: actor.apiKeyId,
      organizationId: actor.organizationId,
      key,
      method: req.method,
      path,
      body: req.body,
    });
    if (claim.kind === 'replay') {
      res.status(claim.status);
      res.setHeader('Idempotent-Replayed', 'true');
      return lastValueFrom(of(claim.body));
    }
    try {
      const body = await lastValueFrom(next.handle(), { defaultValue: undefined });
      await this.store.complete(claim.rowId, res.statusCode, body);
      return body;
    } catch (error) {
      await this.store.release(claim.rowId);
      throw error;
    }
  }
}
