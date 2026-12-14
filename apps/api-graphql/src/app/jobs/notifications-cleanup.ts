import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InAppNotificationsService } from '@signatrak/server/notifications';

const EVERY_MS = 60 * 60 * 1000;

/** FR-07-051: bell items older than 90 days are removed, hourly. */
@Injectable()
export class NotificationsCleanup {
  private readonly logger = new Logger(NotificationsCleanup.name);
  private readonly enabled = process.env['JOBS_ENABLED'] !== 'false';

  constructor(private readonly bell: InAppNotificationsService) {}

  @Interval(EVERY_MS)
  async tick(): Promise<void> {
    if (!this.enabled) return;
    try {
      const removed = await this.bell.purgeOld();
      if (removed > 0) this.logger.log(`Removed ${removed} old bell items`);
    } catch (error) {
      this.logger.error(`Bell cleanup failed: ${String(error)}`);
    }
  }
}
