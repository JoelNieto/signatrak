import { applyDecorators, UseFilters, UseGuards, UseInterceptors } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ProblemDetailsDto } from './problem-details.dto';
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
    ApiBadRequestResponse({
      type: ProblemDetailsDto,
      description: 'validationFailed: revisa `errors` (FR-08-062)',
    }),
    ApiUnauthorizedResponse({
      type: ProblemDetailsDto,
      description: 'invalidApiKey o keySenderInactive (FR-08-004, FR-08-006)',
    }),
    ApiForbiddenResponse({
      type: ProblemDetailsDto,
      description: 'insufficientScope: a la clave le falta el permiso (D3)',
    }),
    ApiTooManyRequestsResponse({
      type: ProblemDetailsDto,
      description: 'rateLimited, con Retry-After (FR-08-065)',
    }),
  );
}
