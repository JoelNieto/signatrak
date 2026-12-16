import { Module, type DynamicModule, type ModuleMetadata } from '@nestjs/common';
import { AdminNotices } from './admin-notices';
import { ApiKeyGuard } from './api-key.guard';
import { ApiKeysService } from './api-keys.service';
import { IdempotencyInterceptor, IdempotencyService } from './idempotency';
import { IntegrationsJobs } from './integrations-jobs';
import { KeySenderWatch } from './key-sender-watch';
import { ProblemDetailsFilter } from './problem-details.filter';
import { ApiRateLimiter } from './rate-limiter';
import { WebhookHttp } from './webhook-http';
import { WebhookSender } from './webhook-sender';
import { WebhooksService } from './webhooks.service';

const PROVIDERS = [
  ApiKeysService,
  ApiRateLimiter,
  IdempotencyService,
  IdempotencyInterceptor,
  ApiKeyGuard,
  ProblemDetailsFilter,
  IntegrationsJobs,
  AdminNotices,
  KeySenderWatch,
  WebhookHttp,
  WebhooksService,
  WebhookSender,
];

/**
 * FRD-08: API keys, the public API's guard, limits, idempotency and errors,
 * and webhooks. `envelopes` must provide EnvelopeSnapshots (EnvelopesModule):
 * a feature lib cannot import another, so the app passes it in.
 */
@Module({})
export class IntegrationsModule {
  static register(options: { envelopes: NonNullable<ModuleMetadata['imports']> }): DynamicModule {
    return {
      module: IntegrationsModule,
      imports: [...options.envelopes],
      providers: PROVIDERS,
      exports: PROVIDERS,
    };
  }
}
