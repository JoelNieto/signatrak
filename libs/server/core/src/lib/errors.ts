import {
  ConflictException,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';

/**
 * Errors that carry a stable `reason` code (and params) the web app maps to an
 * i18n key. Transports keep the reason: GraphQL puts it in `extensions.reason`,
 * REST in the response body.
 */
export interface ReasonBody {
  reason: string;
  params: Record<string, unknown>;
}

/** The input breaks a business rule or validation (FR-/BR- IDs). HTTP 422. */
export class RuleViolation extends UnprocessableEntityException {
  constructor(
    readonly reason: string,
    readonly params: Record<string, unknown> = {},
  ) {
    super({ statusCode: 422, error: 'Unprocessable Entity', message: reason, reason, params });
  }
}

/** The action is not allowed in the entity's current state (e.g. editing a sent envelope). HTTP 409. */
export class StateConflict extends ConflictException {
  constructor(
    readonly reason: string,
    readonly params: Record<string, unknown> = {},
  ) {
    super({ statusCode: 409, error: 'Conflict', message: reason, reason, params });
  }
}

/** FR-01-042: signed in, but a member of no organization. HTTP 403 with reason `noOrganization`. */
export class NoOrganization extends ForbiddenException {
  readonly reason = 'noOrganization';
  readonly params = {};
  constructor() {
    super({
      statusCode: 403,
      error: 'Forbidden',
      message: 'noOrganization',
      reason: 'noOrganization',
      params: {},
    });
  }
}

/**
 * FR-02-022, BR-02-10: the organization requires two-step verification and
 * this member has not turned it on. HTTP 403 with reason `twoFactorRequired`.
 */
export class TwoFactorRequired extends ForbiddenException {
  readonly reason = 'twoFactorRequired';
  readonly params = {};
  constructor() {
    super({
      statusCode: 403,
      error: 'Forbidden',
      message: 'twoFactorRequired',
      reason: 'twoFactorRequired',
      params: {},
    });
  }
}

/**
 * FR-08-004, FR-08-006: the API key is missing, malformed, unknown or revoked
 * (`invalidApiKey`), or its send-as member can no longer send
 * (`keySenderInactive`). HTTP 401.
 */
export class ApiKeyRejected extends UnauthorizedException {
  readonly params = {};
  constructor(readonly reason: 'invalidApiKey' | 'keySenderInactive' = 'invalidApiKey') {
    super({ statusCode: 401, error: 'Unauthorized', message: reason, reason, params: {} });
  }
}

/** D3: the key lacks the scope this endpoint needs. HTTP 403 naming the scope. */
export class InsufficientScope extends ForbiddenException {
  readonly reason = 'insufficientScope';
  readonly params: { scope: string };
  constructor(scope: string) {
    super({
      statusCode: 403,
      error: 'Forbidden',
      message: 'insufficientScope',
      reason: 'insufficientScope',
      params: { scope },
    });
    this.params = { scope };
  }
}

/** FR-08-065: over the key's limit for this window. HTTP 429 with Retry-After. */
export class RateLimited extends HttpException {
  readonly reason = 'rateLimited';
  readonly params: { retryAfter: number };
  constructor(readonly retryAfterSeconds: number) {
    super(
      {
        statusCode: 429,
        error: 'Too Many Requests',
        message: 'rateLimited',
        reason: 'rateLimited',
        params: { retryAfter: retryAfterSeconds },
      },
      429,
    );
    this.params = { retryAfter: retryAfterSeconds };
  }
}
