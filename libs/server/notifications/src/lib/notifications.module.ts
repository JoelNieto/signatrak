import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type DynamicModule,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { Notifier, SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import { rasterizeSvg } from '@signatrak/server/pdf';
import { emailTransportFor } from './email-transport';
import {
  EMAIL_TRANSPORT,
  NotificationDispatcher,
  SIGNATRAK_EMAIL_LOGO,
  SMS_TRANSPORT,
  type EmailLogo,
} from './notification-dispatcher';
import { NotificationQueue } from './notification-queue';
import { QueuedNotifier } from './queued-notifier';
import { LogSmsTransport } from './sms-transport';

const WORKER_OPTIONS = Symbol('NOTIFICATIONS_WORKER_OPTIONS');

interface WorkerOptions {
  worker: boolean;
}

/** FR-07-002: starts the queue at boot and, where enabled, the worker that sends. */
@Injectable()
class NotificationWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('NotificationWorker');
  constructor(
    private readonly queue: NotificationQueue,
    private readonly dispatcher: NotificationDispatcher,
    @Inject(WORKER_OPTIONS) private readonly options: WorkerOptions,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.start();
    if (!this.options.worker || process.env['JOBS_ENABLED'] === 'false') return;
    await this.queue.work(
      async ({ notificationId }) => {
        await this.dispatcher.deliver(notificationId);
      },
      ({ notificationId }) => this.dispatcher.giveUp(notificationId),
    );
    this.logger.log('Sending notifications');
  }
}

export interface NotificationsModuleOptions {
  /** Run the worker in this app (only one API app needs to). */
  worker: boolean;
  /** The SignaTrak logo file (SVG) for email headers; omit to leave the logo out. */
  logoSvg?: () => string;
}

/**
 * FRD-07: provides the `Notifier` the envelope services use (queues in their
 * transaction) and, with `worker: true`, sends what is queued.
 */
@Global()
@Module({})
export class NotificationsModule {
  static register(options: NotificationsModuleOptions): DynamicModule {
    let logo: Promise<EmailLogo | null> | null = null;
    return {
      module: NotificationsModule,
      providers: [
        NotificationQueue,
        { provide: Notifier, useClass: QueuedNotifier },
        {
          provide: EMAIL_TRANSPORT,
          inject: [SERVER_ENV],
          useFactory: (env: ServerEnv) => emailTransportFor(env),
        },
        { provide: SMS_TRANSPORT, useFactory: () => new LogSmsTransport() },
        {
          provide: SIGNATRAK_EMAIL_LOGO,
          useValue: () =>
            (logo ??= options.logoSvg
              ? rasterizeSvg(options.logoSvg(), 320).catch(() => null)
              : Promise.resolve(null)),
        },
        { provide: WORKER_OPTIONS, useValue: { worker: options.worker } },
        NotificationDispatcher,
        NotificationWorker,
      ],
      exports: [Notifier, NotificationQueue, NotificationDispatcher, EMAIL_TRANSPORT],
    };
  }
}
