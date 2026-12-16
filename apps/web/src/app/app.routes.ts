import type { Route, UrlSegment } from '@angular/router';
import { requireMember, requireMemberChild } from './member.guard';
import { SenderShell } from '@signatrak/web/feature-shell';

/** FRD-01 account screens: their first path segment. */
export const AUTH_PATHS = [
  'crear-cuenta',
  'verificar-correo',
  'iniciar-sesion',
  'restablecer',
  'sin-organizacion',
  // FRD-02: the invitation link opens without the sender shell.
  'invitacion',
];

function authMatcher(segments: UrlSegment[]) {
  return segments[0] && AUTH_PATHS.includes(segments[0].path) ? { consumed: [] } : null;
}

export const appRoutes: Route[] = [
  // Signer ceremony: lazy and outside the sender shell, so it never pulls the dashboard bundle.
  {
    path: 'firmar',
    loadChildren: () => import('@signatrak/web/feature-signing').then((m) => m.signingRoutes),
  },
  // Public verification page (FRD-06): lazy, no account, no dashboard bundle.
  {
    path: 'verificar',
    loadChildren: () => import('@signatrak/web/feature-verify').then((m) => m.verifyRoutes),
  },
  // Developer docs (FRD-08, FR-08-073): public, lazy, no dashboard bundle.
  {
    path: 'docs',
    loadChildren: () => import('@signatrak/web/feature-docs').then((m) => m.docsRoutes),
  },
  // Account screens (FRD-01): lazy and outside the sender shell, no dashboard bundle.
  {
    matcher: authMatcher,
    loadChildren: () => import('@signatrak/web/feature-auth').then((m) => m.authRoutes),
  },
  {
    path: '',
    component: SenderShell,
    canActivate: [requireMember],
    canActivateChild: [requireMemberChild],
    children: [
      {
        path: 'perfil',
        loadChildren: () => import('@signatrak/web/feature-account').then((m) => m.accountRoutes),
      },
      {
        path: 'organizacion',
        loadChildren: () =>
          import('@signatrak/web/feature-organization').then((m) => m.organizationRoutes),
      },
      {
        path: '',
        loadChildren: () =>
          import('@signatrak/web/feature-envelopes').then((m) => m.envelopeRoutes),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
