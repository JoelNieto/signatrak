import type { Routes } from '@angular/router';
import { SigningPage } from './signing.page';
import { SigningTermsPage } from './terms.page';
import { CompletedCopyPage } from './copy/completed-copy.page';

export const signingRoutes: Routes = [
  // Before ':token' so it is never read as a link token.
  { path: 'terminos', component: SigningTermsPage, title: 'title.terms' },
  // FR-07-031: the completed email's link.
  { path: ':token/copia', component: CompletedCopyPage, title: 'title.completedCopy' },
  { path: ':token', component: SigningPage, title: 'title.signing' },
];
