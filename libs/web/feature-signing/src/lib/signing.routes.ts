import type { Routes } from '@angular/router';
import { SigningPage } from './signing.page';

export const signingRoutes: Routes = [{ path: ':token', component: SigningPage }];
