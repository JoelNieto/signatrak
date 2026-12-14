import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { MemberActor } from './actor';
import { ActorGuard, AllowPendingTwoFactor } from './actor.guard';
import { TwoFactorRequired } from './errors';
import type { ServerEnv } from './config';
import { SessionAuthenticator, type RequestHeaders } from './session-authenticator';

const USER = '11111111-1111-4111-8111-111111111111';
const ORG = '22222222-2222-4222-8222-222222222222';
const DEV_HEADERS = { 'x-dev-user-id': USER, 'x-dev-org-id': ORG, 'x-dev-role': 'owner' };
const MEMBER: MemberActor = { kind: 'member', userId: USER, organizationId: ORG, role: 'admin' };

class FakeSessions extends SessionAuthenticator {
  async memberFrom(headers: RequestHeaders) {
    return headers['cookie'] === 'st.session_token=ok' ? MEMBER : null;
  }
}

function contextFor(req: { headers: RequestHeaders; actor?: unknown }): ExecutionContext {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

const guard = (NODE_ENV: ServerEnv['NODE_ENV']) =>
  new ActorGuard({ NODE_ENV } as ServerEnv, new FakeSessions());

describe('ActorGuard (FR-01-012)', () => {
  it('AC-01-13: in production the x-dev-* headers are ignored', async () => {
    await expect(
      guard('production').canActivate(contextFor({ headers: DEV_HEADERS })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('a session authenticates, and wins over dev headers', async () => {
    const req = { headers: { ...DEV_HEADERS, cookie: 'st.session_token=ok' }, actor: undefined };
    await expect(guard('production').canActivate(contextFor(req))).resolves.toBe(true);
    expect(req.actor).toEqual(MEMBER);
  });

  it('outside production, dev headers still work without a session', async () => {
    const req = { headers: DEV_HEADERS, actor: undefined };
    await expect(guard('development').canActivate(contextFor(req))).resolves.toBe(true);
    expect(req.actor).toMatchObject({ userId: USER, role: 'owner' });
  });
});

describe('required two-step verification (FR-02-022, BR-02-10)', () => {
  class PendingSessions extends SessionAuthenticator {
    async memberFrom() {
      return { ...MEMBER, twoFactorPending: true };
    }
  }
  class Me {
    @AllowPendingTwoFactor()
    me() {
      return null;
    }
    envelopes() {
      return null;
    }
  }
  const contextOn = (handler: keyof Me) =>
    ({
      ...contextFor({ headers: {} }),
      getHandler: () => Me.prototype[handler],
      getClass: () => Me,
    }) as unknown as ExecutionContext;
  const pending = new ActorGuard(
    { NODE_ENV: 'production' } as ServerEnv,
    new PendingSessions(),
    new Reflector(),
  );

  it('AC-02-10: every operation but `me` answers twoFactorRequired', async () => {
    await expect(pending.canActivate(contextOn('envelopes'))).rejects.toBeInstanceOf(
      TwoFactorRequired,
    );
    await expect(pending.canActivate(contextOn('me'))).resolves.toBe(true);
  });
});
