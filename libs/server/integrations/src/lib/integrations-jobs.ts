import { Injectable } from '@nestjs/common';
import { IdempotencyService } from './idempotency';
import { ApiRateLimiter } from './rate-limiter';

/** Hourly housekeeping for the public API (FR-08-064, FR-08-065). */
@Injectable()
export class IntegrationsJobs {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly limiter: ApiRateLimiter,
  ) {}

  async runAll(now = new Date()): Promise<{ idempotencyKeys: number; rateBuckets: number }> {
    return {
      idempotencyKeys: await this.idempotency.cleanup(now),
      rateBuckets: await this.limiter.cleanup(now),
    };
  }
}
