import type { Route } from '@angular/router';
import { SenderShell } from './sender-shell';

export const appRoutes: Route[] = [
  // Signer ceremony: lazy and outside the sender shell, so it never pulls the dashboard bundle.
  {
    path: 'firmar',
    loadChildren: () => import('@signatrak/web/feature-signing').then((m) => m.signingRoutes),
  },
  {
    path: '',
    component: SenderShell,
    children: [
      {
        path: '',
        loadChildren: () =>
          import('@signatrak/web/feature-envelopes').then((m) => m.envelopeRoutes),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
