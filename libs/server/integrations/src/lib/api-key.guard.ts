import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiKeyRejected, InsufficientScope, RateLimited, type Actor } from '@signatrak/server/core';
import type { ApiScope } from '@signatrak/shared/domain';
import { ApiKeysService } from './api-keys.service';
import { ApiRateLimiter, type RateLimitResult } from './rate-limiter';

const SCOPES = 'st:apiScopes';
const CREATION = 'st:apiCreation';

/** D3: the scopes an endpoint needs; a key must hold all of them. */
export const RequireScopes = (...scopes: ApiScope[]) => SetMetadata(SCOPES, scopes);

/** FR-08-065: the endpoint also counts against the key's creation limit. */
export const CountsAsCreation = () => SetMetadata(CREATION, true);

interface ApiRequest {
  headers: Record<string, string | string[] | undefined>;
  actor?: Actor;
}

interface ApiResponse {
  setHeader(name: string, value: string): unknown;
}

function bearer(req: ApiRequest): string | null {
  const raw = req.headers['authorization'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(value ?? '');
  return m ? m[1] : null;
}

/**
 * FRD-08 public routes: the request must carry `Authorization: Bearer stk_…`.
 * Session cookies and dev headers are never accepted here (FR-08 "API keys and
 * authentication"). Then the per-key rate limits (FR-08-065) and the scopes
 * (D3) are checked, in that order.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly keys: ApiKeysService,
    private readonly limiter: ApiRateLimiter,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ApiRequest>();
    const res = context.switchToHttp().getResponse<ApiResponse>();
    const token = bearer(req);
    if (!token) throw new ApiKeyRejected();
    const actor = await this.keys.authenticate(token);
    req.actor = actor;

    const requests = await this.limiter.hit(actor, 'requests');
    setRateHeaders(res, requests);
    if (requests.exceeded) throw new RateLimited(requests.resetSeconds);
    const creation = this.reflector.getAllAndOverride<boolean>(CREATION, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (creation) {
      const created = await this.limiter.hit(actor, 'creations');
      if (created.exceeded) {
        setRateHeaders(res, created);
        throw new RateLimited(created.resetSeconds);
      }
    }

    const needed =
      this.reflector.getAllAndOverride<ApiScope[]>(SCOPES, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    for (const scope of needed) {
      if (!actor.scopes.includes(scope)) throw new InsufficientScope(scope);
    }
    return true;
  }
}

/** FR-08-065: the IETF RateLimit header fields. */
function setRateHeaders(res: ApiResponse, state: RateLimitResult): void {
  res.setHeader('RateLimit-Limit', String(state.limit));
  res.setHeader('RateLimit-Remaining', String(state.remaining));
  res.setHeader('RateLimit-Reset', String(state.resetSeconds));
  if (state.exceeded) res.setHeader('Retry-After', String(state.resetSeconds));
}
