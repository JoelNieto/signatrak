import { Module } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard';
import { ApiKeysService } from './api-keys.service';
import { IdempotencyInterceptor, IdempotencyService } from './idempotency';
import { IntegrationsJobs } from './integrations-jobs';
import { ProblemDetailsFilter } from './problem-details.filter';
import { ApiRateLimiter } from './rate-limiter';

const PROVIDERS = [
  ApiKeysService,
  ApiRateLimiter,
  IdempotencyService,
  IdempotencyInterceptor,
  ApiKeyGuard,
  ProblemDetailsFilter,
  IntegrationsJobs,
];

/** FRD-08: API keys, the public API's guard, limits, idempotency and errors. */
@Module({ providers: PROVIDERS, exports: PROVIDERS })
export class IntegrationsModule {}
