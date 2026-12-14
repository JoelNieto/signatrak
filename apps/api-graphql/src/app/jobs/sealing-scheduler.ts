import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { SealingService } from '@signatrak/server/sealing';

/** Completed envelopes are usually sealed within this (FRD-06: "usually within a minute"). */
const EVERY_MS = 15_000;

/**
 * FR-06-040: runs due sealing jobs. Safe on several instances (jobs are claimed
 * with SKIP LOCKED); JOBS_ENABLED=false keeps an instance out, as for envelope jobs.
 */
@Injectable()
export class SealingScheduler {
  private readonly logger = new Logger(SealingScheduler.name);
  private running = false;
  private readonly enabled = process.env['JOBS_ENABLED'] !== 'false';

  constructor(private readonly sealing: SealingService) {}

  @Interval(EVERY_MS)
  async tick(): Promise<void> {
    if (!this.enabled || this.running) return;
    this.running = true;
    try {
      const run = await this.sealing.runDue();
      if (run.sealed + run.failed > 0) this.logger.log(`Sealing: ${JSON.stringify(run)}`);
    } catch (error) {
      this.logger.error(`Sealing run failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
