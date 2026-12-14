import type { Routes } from '@angular/router';
import { VerifyPage } from './verify.page';

/** `/verificar` and the certificate's QR target `/verificar/{code}` (FR-06-055). */
export const verifyRoutes: Routes = [
  { path: '', component: VerifyPage, title: 'title.verify' },
  { path: ':code', component: VerifyPage, title: 'title.verify' },
];
