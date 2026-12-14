import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';
import { AuthApi } from './auth-api';
import { AuthLayout } from './auth-layout';
import { fieldOf, looksLikeEmail, PASSWORD_MAX, PASSWORD_MIN } from './form-field';

/**
 * Restablecer contraseña (FR-01-030, FR-01-031). Without a token it asks for
 * the email and always answers the same (BR-01-04); with the emailed token it
 * sets the new password, which ends every session.
 */
@Component({
  selector: 'st-reset-password-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout, ButtonDirective, InputDirective, RouterLink, TranslatePipe],
  template: `
    <st-auth-layout [heading]="token() ? 'auth.reset.newTitle' : 'auth.reset.title'">
      @if (done(); as message) {
        <p class="mt-4 text-body" role="status">{{ message | t }}</p>
      } @else if (token()) {
        <form class="mt-6 flex flex-col gap-2" (submit)="save($event)" novalidate>
          <label for="st-rp-password" class="text-label">{{ 'auth.field.newPassword' | t }}</label>
          <input
            stInput
            id="st-rp-password"
            name="password"
            type="password"
            autocomplete="new-password"
            [attr.maxlength]="max"
            [attr.aria-invalid]="problem() ? true : null"
            aria-describedby="st-rp-hint st-rp-error"
          />
          <p id="st-rp-hint" class="text-caption text-ink-muted">{{ 'auth.password.hint' | t }}</p>
          <p id="st-rp-error" class="min-h-5 text-body-sm text-danger" role="alert">
            @if (problem(); as p) {
              {{ p.key | t: p.params }}
            }
          </p>
          <button stButton size="lg" type="submit" [loading]="busy()">
            {{ 'auth.reset.save' | t }}
          </button>
        </form>
      } @else {
        <p class="mt-3 text-body text-ink-muted">{{ 'auth.reset.intro' | t }}</p>
        <form class="mt-6 flex flex-col gap-2" (submit)="send($event)" novalidate>
          <label for="st-rp-email" class="text-label">{{ 'auth.field.email' | t }}</label>
          <input
            stInput
            id="st-rp-email"
            name="email"
            type="email"
            autocomplete="email"
            [attr.aria-invalid]="problem() ? true : null"
            aria-describedby="st-rp-error"
          />
          <p id="st-rp-error" class="min-h-5 text-body-sm text-danger" role="alert">
            @if (problem(); as p) {
              {{ p.key | t: p.params }}
            }
          </p>
          <button stButton size="lg" type="submit" [loading]="busy()">
            {{ 'auth.reset.send' | t }}
          </button>
        </form>
      }
      <a
        routerLink="/iniciar-sesion"
        class="mt-6 inline-block text-body-sm text-brand underline focus-ring"
      >
        {{ 'auth.backToSignIn' | t }}
      </a>
    </st-auth-layout>
  `,
})
export class ResetPasswordPage {
  readonly token = input<string | undefined>(undefined);

  private readonly api = inject(AuthApi);

  protected readonly max = PASSWORD_MAX;
  protected readonly busy = signal(false);
  protected readonly done = signal<MessageKey | null>(null);
  protected readonly problem = signal<{ key: MessageKey; params: MessageParams } | null>(null);

  protected async send(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const email = fieldOf(event.target as HTMLFormElement, 'email').toLowerCase();
    if (!looksLikeEmail(email)) {
      this.problem.set({ key: 'auth.field.emailInvalid', params: {} });
      return;
    }
    this.busy.set(true);
    this.problem.set(null);
    const result = await this.api.requestReset(email);
    this.busy.set(false);
    // BR-01-04: only a rate limit or an outage is worth showing; never "no such account".
    if (!result.ok && result.problem.key !== 'auth.error') this.problem.set(result.problem);
    else this.done.set('auth.reset.sent');
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const token = this.token();
    if (this.busy() || !token) return;
    const password = fieldOf(event.target as HTMLFormElement, 'password', false);
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      this.problem.set({
        key: password.length < PASSWORD_MIN ? 'auth.password.tooShort' : 'auth.password.tooLong',
        params: {},
      });
      return;
    }
    this.busy.set(true);
    this.problem.set(null);
    const result = await this.api.resetPassword(token, password);
    this.busy.set(false);
    if (!result.ok) this.problem.set(result.problem);
    else this.done.set('auth.reset.done');
  }
}
