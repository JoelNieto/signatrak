import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MessageKey } from '@signatrak/shared/i18n';
import { TranslatePipe } from '@signatrak/web/ui';
import { EventsSection } from './events-section';
import { NameSection } from './name-section';
import { NotificationsSection } from './notifications-section';
import { PasswordSection } from './password-section';
import { SessionsSection } from './sessions-section';
import { SignatureSection } from './signature-section';
import { TwoFactorSection } from './two-factor-section';

/** Mi perfil (FRD-01 "Screens"): name, saved signature (FR-01-051), password, second factor, sessions, activity, emails (FR-07-052). */
@Component({
  selector: 'st-profile-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EventsSection,
    NameSection,
    NotificationsSection,
    PasswordSection,
    RouterLink,
    SessionsSection,
    SignatureSection,
    TranslatePipe,
    TwoFactorSection,
  ],
  template: `
    <div class="page">
      <h1 class="mb-6 text-heading-lg">{{ 'profile.title' | t }}</h1>
      <div class="flex gap-10">
        <!-- Audit L3: an index for a long page; the account menu links to its anchors. -->
        <nav class="hidden w-52 shrink-0 lg:block" [attr.aria-label]="'profile.index' | t">
          <ul class="sticky top-6 flex flex-col gap-0.5 border-l border-line">
            @for (s of sections; track s.id) {
              <li>
                <a
                  class="-ml-px block border-l-2 border-transparent px-3 py-1.5 text-body-sm text-ink-muted focus-ring hover:border-line-control hover:text-ink"
                  routerLink="."
                  [fragment]="s.id"
                  >{{ s.label | t }}</a
                >
              </li>
            }
          </ul>
        </nav>
        <div class="flex min-w-0 max-w-3xl flex-1 flex-col gap-5">
          <st-name-section id="datos" class="scroll-mt-6" />
          <st-signature-section id="firma" class="scroll-mt-6" />
          <st-password-section id="contrasena" class="scroll-mt-6" />
          <st-two-factor-section id="seguridad" class="scroll-mt-6" />
          <st-notifications-section id="avisos" class="scroll-mt-6" />
          <st-sessions-section id="sesiones" class="scroll-mt-6" />
          <st-events-section id="actividad" class="scroll-mt-6" />
        </div>
      </div>
    </div>
  `,
})
export class ProfilePage {
  protected readonly sections: { id: string; label: MessageKey }[] = [
    { id: 'datos', label: 'profile.name.title' },
    { id: 'firma', label: 'profile.signature.title' },
    { id: 'contrasena', label: 'profile.password.title' },
    { id: 'seguridad', label: 'profile.mfa.title' },
    { id: 'avisos', label: 'profile.notifications.title' },
    { id: 'sesiones', label: 'profile.sessions.title' },
    { id: 'actividad', label: 'profile.events.title' },
  ];
}
