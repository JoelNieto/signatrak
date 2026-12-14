import { Global, Injectable, Logger, Module, type DynamicModule } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { Notifier, SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import { rasterizeSvg } from '@signatrak/server/pdf';
import { DeliveryTracker } from './delivery-tracker';
import { InAppNotificationsService } from './in-app-notifications.service';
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
import { smsTransportFor } from './sms-transport';

/**
 * FR-07-002: the worker that sends what is queued. The app that runs it calls
 * `start()` once it is serving (not when it only emits its schema).
 */
@Injectable()
export class NotificationWorker {
  private readonly logger = new Logger('NotificationWorker');
  constructor(
    private readonly queue: NotificationQueue,
    private readonly dispatcher: NotificationDispatcher,
  ) {}

  async start(): Promise<void> {
    await this.queue.start();
    if (process.env['JOBS_ENABLED'] === 'false') return;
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
  /** The SignaTrak logo file (SVG) for email headers; omit to leave the logo out. */
  logoSvg?: () => string;
}

/**
 * FRD-07: provides the `Notifier` the envelope services use (queues in their
 * transaction) and the `NotificationWorker` that sends what is queued.
 */
@Global()
@Module({})
export class NotificationsModule {
  static register(options: NotificationsModuleOptions = {}): DynamicModule {
    let logo: Promise<EmailLogo | null> | null = null;
    return {
      module: NotificationsModule,
      imports: [AuditModule],
      providers: [
        DeliveryTracker,
        InAppNotificationsService,
        NotificationQueue,
        { provide: Notifier, useClass: QueuedNotifier },
        {
          provide: EMAIL_TRANSPORT,
          inject: [SERVER_ENV],
          useFactory: (env: ServerEnv) => emailTransportFor(env),
        },
        {
          provide: SMS_TRANSPORT,
          inject: [SERVER_ENV],
          useFactory: (env: ServerEnv) => smsTransportFor(env),
        },
        {
          provide: SIGNATRAK_EMAIL_LOGO,
          useValue: () =>
            (logo ??= options.logoSvg
              ? rasterizeSvg(options.logoSvg(), 320).catch(() => null)
              : Promise.resolve(null)),
        },
        NotificationDispatcher,
        NotificationWorker,
      ],
      exports: [
        Notifier,
        NotificationQueue,
        NotificationDispatcher,
        DeliveryTracker,
        InAppNotificationsService,
        EMAIL_TRANSPORT,
        SMS_TRANSPORT,
      ],
    };
  }
}
