import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';
import { AuthApi } from './auth-api';
import { AuthLayout } from './auth-layout';
import { fieldOf } from './form-field';
import { safeReturnUrl } from './return-url';

/** Código de seguridad (FR-01-021): the app's 6-digit code, or a recovery code. */
@Component({
  selector: 'st-second-factor-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout, ButtonDirective, InputDirective, RouterLink, TranslatePipe],
  template: `
    <st-auth-layout heading="auth.mfa.title">
      <p class="mt-3 text-body">
        {{ (recovery() ? 'auth.mfa.recoveryPrompt' : 'auth.mfa.prompt') | t }}
      </p>
      <form class="mt-6 flex flex-col gap-2" (submit)="submit($event)" novalidate>
        <label for="st-mfa-code" class="text-label">{{ 'auth.mfa.codeLabel' | t }}</label>
        <input
          stInput
          id="st-mfa-code"
          name="code"
          class="font-mono tracking-widest sm:max-w-60"
          [attr.inputmode]="recovery() ? null : 'numeric'"
          autocomplete="one-time-code"
          [attr.maxlength]="recovery() ? 32 : 6"
          [attr.aria-invalid]="problem() ? true : null"
          aria-describedby="st-mfa-error"
        />
        <p id="st-mfa-error" class="min-h-5 text-body-sm text-danger" role="alert">
          @if (problem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <button stButton size="lg" type="submit" [loading]="busy()">
          {{ 'auth.mfa.submit' | t }}
        </button>
      </form>
      <div class="mt-6 flex flex-col items-start gap-2 text-body-sm">
        <button stButton variant="quiet" size="sm" type="button" (click)="toggle()">
          {{ (recovery() ? 'auth.mfa.useApp' : 'auth.mfa.useRecovery') | t }}
        </button>
        <a routerLink="/iniciar-sesion" class="text-brand underline focus-ring">
          {{ 'auth.backToSignIn' | t }}
        </a>
      </div>
    </st-auth-layout>
  `,
})
export class SecondFactorPage {
  readonly volver = input<string | undefined>(undefined);

  private readonly api = inject(AuthApi);
  private readonly router = inject(Router);

  protected readonly recovery = signal(false);
  protected readonly busy = signal(false);
  protected readonly problem = signal<{ key: MessageKey; params: MessageParams } | null>(null);

  protected toggle(): void {
    this.recovery.update((v) => !v);
    this.problem.set(null);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const code = fieldOf(event.target as HTMLFormElement, 'code').replace(/\s/g, '');
    if (!code || (!this.recovery() && !/^\d{6}$/.test(code))) {
      this.problem.set({ key: 'auth.mfa.invalid', params: {} });
      return;
    }
    this.busy.set(true);
    this.problem.set(null);
    const result = await this.api.verifySecondFactor(code, this.recovery());
    this.busy.set(false);
    if (!result.ok) {
      this.problem.set(result.problem);
      return;
    }
    await this.router.navigateByUrl(safeReturnUrl(this.volver()));
  }
}
