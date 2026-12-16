import { inject } from '@angular/core';
import { Router, type Routes } from '@angular/router';
import { MembersPage } from './members.page';
import { SettingsAndBrandPage } from './settings-and-brand.page';
import { DevelopersPage } from './developers.page';

/** `/organizacion/*`, inside the sender shell (FRD-02 "Screens and messages"). */
export const organizationRoutes: Routes = [
  { path: 'miembros', component: MembersPage, title: 'org.nav.members' },
  { path: 'configuracion', component: SettingsAndBrandPage, title: 'org.nav.settingsAndBrand' },
  // FRD-08: API keys (Owner and Admins).
  { path: 'desarrolladores', component: DevelopersPage, title: 'org.nav.developers' },
  // Marca now lives on the settings page; old links land on its section.
  {
    path: 'marca',
    redirectTo: () =>
      inject(Router).createUrlTree(['/organizacion/configuracion'], { fragment: 'marca' }),
  },
  { path: '', pathMatch: 'full', redirectTo: 'miembros' },
];
