import type { Routes } from '@angular/router';
import { BrandPage } from './brand.page';
import { MembersPage } from './members.page';
import { OrganizationLayout } from './organization-layout';
import { OrganizationSettingsPage } from './settings.page';

/** `/organizacion/*`, inside the sender shell (FRD-02 "Screens and messages"). */
export const organizationRoutes: Routes = [
  {
    path: '',
    component: OrganizationLayout,
    children: [
      { path: 'miembros', component: MembersPage, title: 'org.nav.members' },
      { path: 'configuracion', component: OrganizationSettingsPage, title: 'org.nav.settings' },
      { path: 'marca', component: BrandPage, title: 'org.nav.brand' },
      { path: '', pathMatch: 'full', redirectTo: 'miembros' },
    ],
  },
];
