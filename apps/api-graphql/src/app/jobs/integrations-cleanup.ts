import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { IntegrationsJobs } from '@signatrak/server/integrations';

const EVERY_MS = 60 * 60 * 1000;

/** FR-08-064, FR-08-065: expired Idempotency-Keys and old rate windows, hourly. */
@Injectable()
export class IntegrationsCleanup {
  private readonly logger = new Logger(IntegrationsCleanup.name);
  private readonly enabled = process.env['JOBS_ENABLED'] !== 'false';

  constructor(private readonly jobs: IntegrationsJobs) {}

  @Interval(EVERY_MS)
  async tick(): Promise<void> {
    if (!this.enabled) return;
    try {
      const run = await this.jobs.runAll();
      if (run.idempotencyKeys + run.rateBuckets > 0) {
        this.logger.log(`Integrations cleanup: ${JSON.stringify(run)}`);
      }
    } catch (error) {
      this.logger.error(`Integrations cleanup failed: ${String(error)}`);
    }
  }
}
