import { Inject, Injectable } from '@nestjs/common';
import { lt, sql } from 'drizzle-orm';
import { rateLimitBuckets, type Database } from '@signatrak/server/db';
import { DATABASE, type ApiClientActor } from '@signatrak/server/core';
import {
  API_RATE_LIMITS,
  rateLimitState,
  rateWindowStart,
  type ApiRateBucket,
} from '@signatrak/shared/domain';

export interface RateLimitResult {
  limit: number;
  remaining: number;
  resetSeconds: number;
  exceeded: boolean;
}

/**
 * FR-08-065, D10: per-key counters in Postgres, so every API instance shares
 * them. One upsert per request and bucket.
 */
@Injectable()
export class ApiRateLimiter {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async hit(
    actor: ApiClientActor,
    bucket: ApiRateBucket,
    now = new Date(),
  ): Promise<RateLimitResult> {
    const limit = API_RATE_LIMITS[bucket][actor.mode ?? 'live'];
    const [row] = await this.db
      .insert(rateLimitBuckets)
      .values({
        organizationId: actor.organizationId,
        apiKeyId: actor.apiKeyId,
        bucket,
        windowStart: rateWindowStart(now),
        count: 1,
      })
      .onConflictDoUpdate({
        target: [rateLimitBuckets.apiKeyId, rateLimitBuckets.bucket, rateLimitBuckets.windowStart],
        set: { count: sql`${rateLimitBuckets.count} + 1` },
      })
      .returning({ count: rateLimitBuckets.count });
    return rateLimitState(limit, row.count, now);
  }

  /** Windows older than an hour are no longer needed. */
  async cleanup(now = new Date()): Promise<number> {
    const done = await this.db
      .delete(rateLimitBuckets)
      .where(lt(rateLimitBuckets.windowStart, new Date(now.getTime() - 3_600_000)))
      .returning({ id: rateLimitBuckets.id });
    return done.length;
  }
}
