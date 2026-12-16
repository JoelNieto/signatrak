import {
  applyDecorators,
  ArgumentsHost,
  CanActivate,
  Catch,
  ExecutionContext,
  Inject,
  Injectable,
  Optional,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { BaseExceptionFilter, Reflector } from '@nestjs/core';
import { ApiBearerAuth, ApiCookieAuth } from '@nestjs/swagger';
import {
  ActorGuard,
  SERVER_ENV,
  SessionAuthenticator,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import { looksLikeApiKey } from '@signatrak/shared/domain';
import { ApiKeyGuard } from './api-key.guard';
import { ProblemDetailsFilter } from './problem-details.filter';
import { API_KEY_SECURITY } from './public-api';

interface KeyOrSessionRequest {
  headers: Record<string, string | string[] | undefined>;
  actor?: Actor;
}

/** The request carries `Authorization: Bearer stk_…`. */
export function carriesApiKey(req: Pick<KeyOrSessionRequest, 'headers'>): boolean {
  const raw = req.headers['authorization'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(value ?? '');
  return !!m && looksLikeApiKey(m[1]);
}

/**
 * For the few paths the app and the public API share, such as
 * `GET /v1/envelopes/{id}/download` (FRD-08 "Endpoints"): an API key goes
 * through ApiKeyGuard (limits and scopes), anything else through the member
 * session guard.
 */
@Injectable()
export class KeyOrSessionGuard implements CanActivate {
  private readonly session: ActorGuard;

  constructor(
    private readonly apiKeys: ApiKeyGuard,
    @Inject(SERVER_ENV) env: ServerEnv,
    reflector: Reflector,
    @Optional() sessions?: SessionAuthenticator,
  ) {
    this.session = new ActorGuard(env, sessions, reflector);
  }

  canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<KeyOrSessionRequest>();
    return carriesApiKey(req)
      ? this.apiKeys.canActivate(context)
      : this.session.canActivate(context);
  }
}

/** problem+json for API-key calls (FR-08-062); the app's usual errors otherwise. */
@Catch()
@Injectable()
export class KeyOrSessionErrorsFilter extends BaseExceptionFilter {
  private readonly problems = new ProblemDetailsFilter();

  override catch(exception: unknown, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<KeyOrSessionRequest>();
    if (req.actor?.kind === 'api' || carriesApiKey(req)) {
      this.problems.catch(exception, host);
      return;
    }
    super.catch(exception, host);
  }
}

/** A route both the web app (session) and API keys may call. */
export function KeyOrSession() {
  return applyDecorators(
    UseGuards(KeyOrSessionGuard),
    UseFilters(KeyOrSessionErrorsFilter),
    ApiBearerAuth(API_KEY_SECURITY),
    ApiCookieAuth('session'),
  );
}
