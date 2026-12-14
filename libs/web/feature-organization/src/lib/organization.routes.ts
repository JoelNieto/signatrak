import type { Routes } from '@angular/router';
import { MembersPage } from './members.page';
import { OrganizationSettingsPage } from './settings.page';

/** `/organizacion/*`, inside the sender shell (FRD-02 "Screens and messages"). */
export const organizationRoutes: Routes = [
  { path: 'miembros', component: MembersPage },
  { path: 'configuracion', component: OrganizationSettingsPage },
  { path: '', pathMatch: 'full', redirectTo: 'miembros' },
];
