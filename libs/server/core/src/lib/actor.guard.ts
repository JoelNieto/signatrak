import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { isUuid, MEMBER_ROLES, type MemberRole } from '@signatrak/shared/domain';
import type { Actor } from './actor';
import type { ServerEnv } from './config';
import { SessionAuthenticator } from './session-authenticator';
import { SERVER_ENV } from './tokens';

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  actor?: Actor;
}

function getRequest(context: ExecutionContext): RequestLike {
  if (context.getType<string>() === 'graphql') {
    return GqlExecutionContext.create(context).getContext<{ req: RequestLike }>().req;
  }
  return context.switchToHttp().getRequest<RequestLike>();
}

function header(req: RequestLike, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Resolves the Actor for the request (FR-01-012).
 *
 * A member's session cookie comes first. Outside production only, and only
 * when no session came with the request, the actor can still come from the
 * x-dev-user-id / x-dev-org-id / x-dev-role headers that local tools and the
 * integration specs use; in production they are ignored (AC-01-13).
 * TODO(FRD-08): API-key auth for API clients.
 */
@Injectable()
export class ActorGuard implements CanActivate {
  constructor(
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
    @Optional() private readonly sessions?: SessionAuthenticator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = getRequest(context);
    const member = this.sessions ? await this.sessions.memberFrom(req.headers) : null;
    if (member) {
      req.actor = member;
      return true;
    }
    if (this.env.NODE_ENV === 'production') throw new UnauthorizedException();
    const userId = header(req, 'x-dev-user-id');
    const organizationId = header(req, 'x-dev-org-id');
    const role = (header(req, 'x-dev-role') ?? 'member') as MemberRole;
    if (
      !userId ||
      !organizationId ||
      !isUuid(userId) ||
      !isUuid(organizationId) ||
      !MEMBER_ROLES.includes(role)
    ) {
      throw new UnauthorizedException();
    }
    req.actor = { kind: 'member', userId, organizationId, role };
    return true;
  }
}

/** Injects the Actor resolved by ActorGuard. */
export const CurrentActor = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const actor = getRequest(context).actor;
  if (!actor) throw new UnauthorizedException();
  return actor;
});
