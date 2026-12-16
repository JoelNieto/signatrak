import { Injectable } from '@nestjs/common';
import { IdempotencyService } from './idempotency';
import { KeySenderWatch } from './key-sender-watch';
import { ApiRateLimiter } from './rate-limiter';
import { WebhookSender } from './webhook-sender';

export interface IntegrationsRun {
  idempotencyKeys: number;
  rateBuckets: number;
  webhookDeliveries: number;
  keysWithoutSender: number;
}

/** Hourly housekeeping for the public API (FR-08-006, FR-08-046, FR-08-064, FR-08-065). */
@Injectable()
export class IntegrationsJobs {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly limiter: ApiRateLimiter,
    private readonly webhooks: WebhookSender,
    private readonly keySenders: KeySenderWatch,
  ) {}

  async runAll(now = new Date()): Promise<IntegrationsRun> {
    return {
      idempotencyKeys: await this.idempotency.cleanup(now),
      rateBuckets: await this.limiter.cleanup(now),
      webhookDeliveries: await this.webhooks.cleanup(now),
      keysWithoutSender: await this.keySenders.run(now),
    };
  }
}
