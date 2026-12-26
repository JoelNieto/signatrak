import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss, type Job } from 'pg-boss';
import { SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import type { Transaction } from '@signatrak/server/db';
import { LIMITS } from '@signatrak/shared/domain';
import { describeQueueError } from './queue-error';

export const NOTIFICATIONS_QUEUE = 'notifications';
/** FR-07-003: where a notification lands after its last retry. */
export const NOTIFICATIONS_DEAD_LETTER = 'notifications-failed';

export interface NotificationJob {
  notificationId: string;
}

/**
 * pg-boss in its own `pgboss` schema of the application database (FRD-07
 * Decisions). Jobs are inserted through the caller's Drizzle transaction, so
 * they commit or roll back with the change that caused them (FR-07-001).
 */
@Injectable()
export class NotificationQueue implements OnApplicationShutdown {
  private readonly logger = new Logger(NotificationQueue.name);
  private readonly boss: PgBoss;
  private starting: Promise<void> | null = null;

  constructor(@Inject(SERVER_ENV) env: Pick<ServerEnv, 'DATABASE_URL'>) {
    this.boss = new PgBoss({ connectionString: env.DATABASE_URL, schema: 'pgboss', max: 4 });
    this.boss.on('error', (error) => {
      const { message, stack } = describeQueueError(error);
      this.logger.error(`pg-boss: ${message}`, stack);
    });
  }

  /** Installs or migrates the pgboss schema and the two queues. Safe to call again. */
  start(): Promise<void> {
    this.starting ??= (async () => {
      await this.boss.start();
      if (!(await this.boss.getQueue(NOTIFICATIONS_DEAD_LETTER))) {
        await this.boss.createQueue(NOTIFICATIONS_DEAD_LETTER);
      }
      if (!(await this.boss.getQueue(NOTIFICATIONS_QUEUE))) {
        await this.boss.createQueue(NOTIFICATIONS_QUEUE, {
          retryLimit: LIMITS.notificationRetries,
          retryDelay: LIMITS.notificationRetryDelaySeconds,
          retryBackoff: true,
          retryDelayMax: LIMITS.notificationRetryDelayMaxSeconds,
          deadLetter: NOTIFICATIONS_DEAD_LETTER,
          expireInSeconds: 120,
        });
      }
    })();
    return this.starting;
  }

  /** Queues one job per notification inside `tx` (FR-07-001). */
  async add(tx: Transaction, notificationIds: readonly string[]): Promise<void> {
    if (notificationIds.length === 0) return;
    await this.start();
    await this.boss.insert(
      NOTIFICATIONS_QUEUE,
      notificationIds.map((notificationId) => ({ data: { notificationId } })),
      { db: fromDrizzle(tx, sql) },
    );
  }

  /** FR-07-002: runs `handler` for each queued job; a thrown error schedules a retry. */
  async work(
    handler: (job: NotificationJob) => Promise<void>,
    onDeadLetter: (job: NotificationJob) => Promise<void>,
  ): Promise<void> {
    await this.start();
    const each =
      (fn: (job: NotificationJob) => Promise<void>) => async (jobs: Job<NotificationJob>[]) => {
        for (const job of jobs) await fn(job.data);
      };
    await this.boss.work<NotificationJob>(
      NOTIFICATIONS_QUEUE,
      // One job per fetch, so one failure retries only itself; a full fetch fetches again at once.
      { pollingIntervalSeconds: 2, batchSize: 1, burstWhenBatchFull: true },
      each(handler),
    );
    await this.boss.work<NotificationJob>(
      NOTIFICATIONS_DEAD_LETTER,
      { pollingIntervalSeconds: 30 },
      each(onDeadLetter),
    );
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.starting) await this.boss.stop({ graceful: true, timeout: 10_000 });
  }
}
