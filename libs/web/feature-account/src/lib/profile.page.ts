import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';
import { EventsSection } from './events-section';
import { NameSection } from './name-section';
import { NotificationsSection } from './notifications-section';
import { PasswordSection } from './password-section';
import { SessionsSection } from './sessions-section';
import { TwoFactorSection } from './two-factor-section';

/** Mi perfil (FRD-01 "Screens"): name, password, second factor, sessions, activity, emails (FR-07-052). */
@Component({
  selector: 'st-profile-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EventsSection,
    NameSection,
    NotificationsSection,
    PasswordSection,
    SessionsSection,
    TranslatePipe,
    TwoFactorSection,
  ],
  template: `
    <div class="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
      <h1 class="text-heading-lg">{{ 'profile.title' | t }}</h1>
      <st-name-section />
      <st-password-section />
      <st-two-factor-section id="seguridad" class="scroll-mt-6" />
      <st-notifications-section id="avisos" class="scroll-mt-6" />
      <st-sessions-section />
      <st-events-section />
    </div>
  `,
})
export class ProfilePage {}
