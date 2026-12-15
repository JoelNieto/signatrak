import type { Routes } from '@angular/router';
import { ProfilePage } from './profile.page';
import { TwoFactorRequiredPage } from './two-factor-required.page';

/** `/perfil`, inside the sender shell (FRD-01 "Screens"). */
export const accountRoutes: Routes = [
  { path: '', component: ProfilePage, title: 'profile.title' },
  // FR-02-022: where a member is sent while their organization requires two-step verification.
  { path: 'verificacion', component: TwoFactorRequiredPage, title: 'title.twoFactorRequired' },
];
