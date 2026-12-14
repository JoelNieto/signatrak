import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { MemberSession } from '@signatrak/web/data-access';

/**
 * FR-01-012: the sender app needs a signed-in member. Without a session the
 * member signs in and comes back here; with no organization left they see
 * the empty state (FR-01-042).
 */
export const requireMember: CanActivateFn = async (_route, state) => {
  const router = inject(Router);
  switch (await inject(MemberSession).check()) {
    case 'signedOut':
      return router.createUrlTree(['/iniciar-sesion'], {
        queryParams: state.url === '/' ? {} : { volver: state.url },
      });
    case 'noOrganization':
      return router.createUrlTree(['/sin-organizacion']);
    default:
      // 'error': let the page load and show its own retry.
      return true;
  }
};
