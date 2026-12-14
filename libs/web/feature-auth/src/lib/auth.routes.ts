import type { Routes } from '@angular/router';
import { InvitationPage } from './invitation.page';
import { NoOrganizationPage } from './no-organization.page';
import { ResetPasswordPage } from './reset-password.page';
import { SecondFactorPage } from './second-factor.page';
import { SignInPage } from './sign-in.page';
import { SignUpPage } from './sign-up.page';
import { VerifyEmailPage } from './verify-email.page';

/** FRD-01 and FRD-02 "Screens and messages": the account screens, outside the sender shell. */
export const authRoutes: Routes = [
  { path: 'crear-cuenta', component: SignUpPage },
  { path: 'verificar-correo', component: VerifyEmailPage },
  { path: 'iniciar-sesion', component: SignInPage },
  { path: 'iniciar-sesion/codigo', component: SecondFactorPage },
  { path: 'restablecer', component: ResetPasswordPage },
  { path: 'sin-organizacion', component: NoOrganizationPage },
  // FRD-02: the invitation link.
  { path: 'invitacion/:token', component: InvitationPage },
];
