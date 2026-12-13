import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { isUuid, MEMBER_ROLES, type MemberRole } from '@signatrak/shared/domain';
import type { Actor } from './actor';
import type { ServerEnv } from './config';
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
 * Resolves the Actor for the request.
 *
 * TODO(FRD-01, FRD-08): replace with session auth for members and API-key auth
 * for API clients. Until then, outside production only, the actor comes from
 * the x-dev-user-id / x-dev-org-id / x-dev-role headers. In production every
 * request is rejected, so this can never ship as an open door.
 */
@Injectable()
export class ActorGuard implements CanActivate {
  constructor(@Inject(SERVER_ENV) private readonly env: ServerEnv) {}

  canActivate(context: ExecutionContext): boolean {
    const req = getRequest(context);
    if (this.env.NODE_ENV === 'production') {
      throw new UnauthorizedException();
    }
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
