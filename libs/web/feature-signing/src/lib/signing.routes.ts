import type { Routes } from '@angular/router';
import { SigningPage } from './signing.page';
import { SigningTermsPage } from './terms.page';

export const signingRoutes: Routes = [
  // Before ':token' so it is never read as a link token.
  { path: 'terminos', component: SigningTermsPage, title: 'title.terms' },
  { path: ':token', component: SigningPage, title: 'title.signing' },
];
