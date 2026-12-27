import type { Route } from '@angular/router';
import { provideDataAccess } from '@signatrak/web/data-access';
import { SenderShell } from '@signatrak/web/feature-shell';
import { environment } from '../environments/environment';
import { requireMember, requireMemberChild } from './member.guard';

/** Member pages: inside the sender shell, behind the member guard (FR-01-012). */
export const senderRoutes: Route[] = [
  {
    path: '',
    component: SenderShell,
    providers: [provideDataAccess(environment)],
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
];
