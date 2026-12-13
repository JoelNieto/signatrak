import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { EnvelopeJobsService } from '@signatrak/server/envelopes';

/** How often time-driven envelope work runs. Expiry lands within this of 23:59 (BR-03-10). */
const EVERY_MS = 60_000;

/**
 * Runs the envelope jobs on a timer. Safe on several instances (each envelope
 * is locked with SKIP LOCKED); set JOBS_ENABLED=false to keep an instance out.
 */
@Injectable()
export class EnvelopeScheduler {
  private readonly logger = new Logger(EnvelopeScheduler.name);
  private running = false;
  private readonly enabled = process.env['JOBS_ENABLED'] !== 'false';

  constructor(private readonly jobs: EnvelopeJobsService) {}

  @Interval(EVERY_MS)
  async tick(): Promise<void> {
    if (!this.enabled || this.running) return;
    this.running = true;
    try {
      const run = await this.jobs.runAll();
      if (Object.values(run).some((n) => n > 0))
        this.logger.log(`Envelope jobs: ${JSON.stringify(run)}`);
    } catch (error) {
      this.logger.error(`Envelope jobs failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
