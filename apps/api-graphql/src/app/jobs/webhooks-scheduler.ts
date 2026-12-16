import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { WebhookSender } from '@signatrak/server/integrations';

/** Deliveries leave within seconds of the event (FR-08-042). */
const EVERY_MS = 2_000;

/**
 * FR-08-042..045: sends due webhook deliveries. Safe on several instances
 * (rows are claimed with SKIP LOCKED and a lease); JOBS_ENABLED=false keeps
 * an instance out, as for the other jobs.
 */
@Injectable()
export class WebhooksScheduler {
  private readonly logger = new Logger(WebhooksScheduler.name);
  private running = false;
  private readonly enabled = process.env['JOBS_ENABLED'] !== 'false';

  constructor(private readonly sender: WebhookSender) {}

  @Interval(EVERY_MS)
  async tick(): Promise<void> {
    if (!this.enabled || this.running) return;
    this.running = true;
    try {
      const run = await this.sender.runDue();
      if (run.delivered + run.failed > 0) this.logger.log(`Webhooks: ${JSON.stringify(run)}`);
    } catch (error) {
      this.logger.error(`Webhook run failed: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
