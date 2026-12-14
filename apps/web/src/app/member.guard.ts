import { inject } from '@angular/core';
import { Router, type CanActivateChildFn, type CanActivateFn } from '@angular/router';
import { MemberSession } from '@signatrak/web/data-access';

/**
 * FR-01-012: the sender app needs a signed-in member. Without a session the
 * member signs in and comes back here; with no organization left they see
 * the empty state (FR-01-042).
 */
/** FR-02-022: the screen a member without the required second factor is kept on. */
export const TWO_FACTOR_REQUIRED_URL = '/perfil/verificacion';

export const requireMember: CanActivateFn = async (_route, state) => {
  const router = inject(Router);
  const session = inject(MemberSession);
  switch (await session.check()) {
    case 'signedOut':
      return router.createUrlTree(['/iniciar-sesion'], {
        queryParams: state.url === '/' ? {} : { volver: state.url },
      });
    case 'noOrganization':
      return router.createUrlTree(['/sin-organizacion']);
    case 'member': {
      // AC-02-10: only the screen that turns it on, until it is on.
      const m = session.member();
      const pending = !!m?.twoFactorRequired && !m.twoFactorEnabled;
      if (pending && state.url !== TWO_FACTOR_REQUIRED_URL) {
        return router.createUrlTree([TWO_FACTOR_REQUIRED_URL]);
      }
      return true;
    }
    default:
      // 'error': let the page load and show its own retry.
      return true;
  }
};

/** Re-checked on every navigation inside the shell, not only on entering it. */
export const requireMemberChild: CanActivateChildFn = (route, state) => requireMember(route, state);
