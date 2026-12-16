import { applyDecorators, UseFilters, UseGuards, UseInterceptors } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiKeyGuard } from './api-key.guard';
import { IdempotencyInterceptor } from './idempotency';
import { ProblemDetailsFilter } from './problem-details.filter';

/** The security scheme name the OpenAPI document uses for API keys. */
export const API_KEY_SECURITY = 'apiKey';

/**
 * Marks a controller as part of the public API (FRD-08): API-key auth with
 * per-key limits instead of the IP throttle, Idempotency-Key on POST, and
 * problem+json errors.
 */
export function PublicApi() {
  return applyDecorators(
    SkipThrottle(),
    UseGuards(ApiKeyGuard),
    UseInterceptors(IdempotencyInterceptor),
    UseFilters(ProblemDetailsFilter),
    ApiBearerAuth(API_KEY_SECURITY),
    ApiUnauthorizedResponse({
      description: 'invalidApiKey o keySenderInactive (FR-08-004, FR-08-006)',
    }),
    ApiForbiddenResponse({ description: 'insufficientScope: a la clave le falta el permiso (D3)' }),
    ApiTooManyRequestsResponse({ description: 'rateLimited, con Retry-After (FR-08-065)' }),
  );
}
