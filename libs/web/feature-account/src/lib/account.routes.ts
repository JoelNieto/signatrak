import type { Routes } from '@angular/router';
import { ProfilePage } from './profile.page';

/** `/perfil`, inside the sender shell (FRD-01 "Screens"). */
export const accountRoutes: Routes = [{ path: '', component: ProfilePage }];
