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
  { path: 'crear-cuenta', component: SignUpPage, title: 'title.signUp' },
  { path: 'verificar-correo', component: VerifyEmailPage, title: 'title.verifyEmail' },
  { path: 'iniciar-sesion', component: SignInPage, title: 'title.signIn' },
  { path: 'iniciar-sesion/codigo', component: SecondFactorPage, title: 'title.secondFactor' },
  { path: 'restablecer', component: ResetPasswordPage, title: 'title.resetPassword' },
  { path: 'sin-organizacion', component: NoOrganizationPage, title: 'title.noOrganization' },
  // FRD-02: the invitation link.
  { path: 'invitacion/:token', component: InvitationPage, title: 'title.invitation' },
];
