import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AccountProfile, MemberSession } from '@signatrak/web/data-access';
import type { MessageKey } from '@signatrak/shared/i18n';
import { TranslatePipe } from '@signatrak/web/ui';
import { problemOf, type Problem } from './profile-errors';

type PreferenceKey = 'recipientSigned' | 'envelopeCompleted' | 'expiringSoon';

/**
 * Perfil > Notificaciones (FR-07-052): turn off the emails a member can do
 * without. The bell keeps showing them (FR-07-053).
 */
@Component({
  selector: 'st-notifications-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <section
      class="rounded-lg border border-line bg-surface p-5 sm:p-6"
      aria-labelledby="st-pnot-title"
    >
      <h2 id="st-pnot-title" class="text-heading-md">{{ 'profile.notifications.title' | t }}</h2>
      <p class="mt-1 text-body-sm text-ink-muted">{{ 'profile.notifications.lead' | t }}</p>
      @if (member()?.notificationPreferences; as prefs) {
        <fieldset class="mt-4 flex flex-col gap-3">
          <legend class="sr-only">{{ 'profile.notifications.title' | t }}</legend>
          @for (key of keys; track key) {
            <label class="flex items-start gap-3">
              <input
                type="checkbox"
                class="mt-1 size-4 accent-brand focus-ring"
                [attr.data-preference]="key"
                [checked]="prefs[key]"
                [disabled]="busy() === key"
                (change)="toggle(key, $any($event.target).checked)"
              />
              <span class="text-body">{{ labels[key] | t }}</span>
            </label>
          }
        </fieldset>
        <p class="mt-3 text-caption text-ink-muted">{{ 'profile.notifications.always' | t }}</p>
        <p class="min-h-5 text-body-sm" role="status" [class.text-danger]="problem()">
          @if (problem(); as p) {
            {{ p.key | t: p.params }}
          } @else if (saved()) {
            {{ 'profile.saved' | t }}
          }
        </p>
      }
    </section>
  `,
})
export class NotificationsSection {
  private readonly profile = inject(AccountProfile);
  protected readonly member = inject(MemberSession).member;
  protected readonly keys: PreferenceKey[] = [
    'recipientSigned',
    'envelopeCompleted',
    'expiringSoon',
  ];
  protected readonly labels: Record<PreferenceKey, MessageKey> = {
    recipientSigned: 'profile.notifications.recipientSigned',
    envelopeCompleted: 'profile.notifications.envelopeCompleted',
    expiringSoon: 'profile.notifications.expiringSoon',
  };
  protected readonly busy = signal<PreferenceKey | null>(null);
  protected readonly saved = signal(false);
  protected readonly problem = signal<Problem | null>(null);

  protected async toggle(key: PreferenceKey, on: boolean): Promise<void> {
    this.busy.set(key);
    this.saved.set(false);
    this.problem.set(null);
    try {
      await this.profile.setNotificationPreference(key, on);
      this.saved.set(true);
    } catch (error) {
      this.problem.set(problemOf(error));
    } finally {
      this.busy.set(null);
    }
  }
}
