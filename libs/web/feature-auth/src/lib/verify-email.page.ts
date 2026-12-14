import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';
import { AuthApi } from './auth-api';
import { AuthLayout } from './auth-layout';
import { fieldOf } from './form-field';
import { safeReturnUrl } from './return-url';

/**
 * Verifica tu correo (FR-01-002, FR-01-003). The emailed link carries
 * `correo` and `codigo` and verifies on open; the code can also be typed when
 * the email was opened on another device. Success signs the member in.
 */
@Component({
  selector: 'st-verify-email-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout, ButtonDirective, InputDirective, RouterLink, TranslatePipe],
  template: `
    <st-auth-layout heading="auth.verify.title">
      @if (verifying()) {
        <p class="mt-4 text-body text-ink-muted" role="status">
          {{ 'auth.verify.verifying' | t }}
        </p>
      } @else {
        @if (correo(); as email) {
          <p class="mt-3 text-body">{{ 'auth.signUp.checkEmail' | t: { email } }}</p>
        }
        <form class="mt-6 flex flex-col gap-2" (submit)="submit($event)" novalidate>
          <label for="st-ve-code" class="text-label">{{ 'auth.verify.codeLabel' | t }}</label>
          <input
            stInput
            id="st-ve-code"
            name="code"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            class="font-mono tracking-widest sm:max-w-48"
            [attr.aria-invalid]="problem() ? true : null"
            aria-describedby="st-ve-status"
          />
          <p
            id="st-ve-status"
            class="min-h-5 text-body-sm"
            role="alert"
            [class.text-danger]="problem()"
            [class.text-ink-muted]="!problem()"
          >
            @if (problem(); as p) {
              {{ p.key | t: p.params }}
            } @else if (resent()) {
              {{ 'auth.verify.resent' | t }}
            }
          </p>
          <div class="flex flex-col gap-3 sm:flex-row">
            <button stButton size="lg" type="submit" [loading]="busy()">
              {{ 'auth.verify.submit' | t }}
            </button>
            @if (correo()) {
              <button
                stButton
                size="lg"
                variant="secondary"
                type="button"
                [loading]="resending()"
                (click)="resend()"
              >
                {{ 'auth.verify.resend' | t }}
              </button>
            }
          </div>
        </form>
        <a
          routerLink="/iniciar-sesion"
          class="mt-6 inline-block text-body-sm text-brand underline focus-ring"
        >
          {{ 'auth.backToSignIn' | t }}
        </a>
      }
    </st-auth-layout>
  `,
})
export class VerifyEmailPage {
  readonly correo = input<string | undefined>(undefined);
  readonly codigo = input<string | undefined>(undefined);
  readonly volver = input<string | undefined>(undefined);

  private readonly api = inject(AuthApi);
  private readonly router = inject(Router);

  protected readonly busy = signal(false);
  protected readonly verifying = signal(false);
  protected readonly resending = signal(false);
  protected readonly resent = signal(false);
  protected readonly problem = signal<{ key: MessageKey; params: MessageParams } | null>(null);

  constructor() {
    // The emailed link: verify straight away.
    effect(() => {
      const email = this.correo();
      const code = this.codigo();
      untracked(() => {
        if (email && code) void this.verify(email, code, true);
      });
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const code = fieldOf(event.target as HTMLFormElement, 'code').replace(/\s/g, '');
    const email = this.correo();
    if (!email || !/^\d{6}$/.test(code)) {
      this.problem.set({ key: 'auth.verify.invalid', params: {} });
      return;
    }
    void this.verify(email, code, false);
  }

  protected async resend(): Promise<void> {
    const email = this.correo();
    if (!email || this.resending()) return;
    this.resending.set(true);
    this.problem.set(null);
    const result = await this.api.resendCode(email);
    this.resending.set(false);
    if (result.ok) this.resent.set(true);
    else this.problem.set(result.problem);
  }

  private async verify(email: string, code: string, fromLink: boolean): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.verifying.set(fromLink);
    this.problem.set(null);
    const result = await this.api.verifyEmail(email, code);
    this.busy.set(false);
    this.verifying.set(false);
    if (!result.ok) {
      this.problem.set(result.problem);
      return;
    }
    await this.router.navigateByUrl(safeReturnUrl(this.volver()));
  }
}
