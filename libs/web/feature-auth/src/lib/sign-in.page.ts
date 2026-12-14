import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';
import { AuthApi } from './auth-api';
import { AuthLayout } from './auth-layout';
import { fieldOf } from './form-field';
import { safeReturnUrl } from './return-url';

/**
 * Iniciar sesión (FR-01-010, FR-01-013). A wrong email and a wrong password
 * read the same (BR-01-04). `volver` brings the member back to the page they
 * were on when the session ended (AC-01-11).
 */
@Component({
  selector: 'st-sign-in-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout, ButtonDirective, InputDirective, RouterLink, TranslatePipe],
  template: `
    <st-auth-layout heading="auth.signIn.title">
      @if (expired()) {
        <p class="mt-3 rounded-md bg-surface-sunken p-3 text-body-sm" role="status">
          {{ 'auth.session.expired' | t }}
        </p>
      }
      <form class="mt-6 flex flex-col gap-4" (submit)="submit($event)" novalidate>
        <div class="flex flex-col gap-1">
          <label for="st-si-email" class="text-label">{{ 'auth.field.email' | t }}</label>
          <input
            stInput
            id="st-si-email"
            name="email"
            type="email"
            autocomplete="username"
            [attr.aria-invalid]="problem() ? true : null"
            aria-describedby="st-si-error"
          />
        </div>
        <div class="flex flex-col gap-1">
          <label for="st-si-password" class="text-label">{{ 'auth.field.password' | t }}</label>
          <input
            stInput
            id="st-si-password"
            name="password"
            type="password"
            autocomplete="current-password"
            [attr.aria-invalid]="problem() ? true : null"
            aria-describedby="st-si-error"
          />
        </div>
        <label class="flex items-center gap-2 text-body-sm">
          <input type="checkbox" name="remember" class="size-4 focus-ring" checked />
          {{ 'auth.signIn.remember' | t }}
        </label>
        <p id="st-si-error" class="min-h-5 text-body-sm text-danger" role="alert">
          @if (problem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <button stButton size="lg" type="submit" [loading]="busy()">
          {{ 'auth.signIn.submit' | t }}
        </button>
      </form>
      <div class="mt-6 flex flex-col gap-2 text-body-sm">
        <a routerLink="/restablecer" class="text-brand underline focus-ring">
          {{ 'auth.signIn.forgot' | t }}
        </a>
        <p class="text-ink-muted">
          {{ 'auth.signIn.noAccount' | t }}
          <a routerLink="/crear-cuenta" class="text-brand underline focus-ring">
            {{ 'auth.signIn.createAccount' | t }}
          </a>
        </p>
      </div>
    </st-auth-layout>
  `,
})
export class SignInPage {
  readonly volver = input<string | undefined>(undefined);
  readonly expirada = input<string | undefined>(undefined);

  private readonly api = inject(AuthApi);
  private readonly router = inject(Router);

  protected readonly expired = computed(() => this.expirada() !== undefined);
  protected readonly busy = signal(false);
  protected readonly problem = signal<{ key: MessageKey; params: MessageParams } | null>(null);

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const form = event.target as HTMLFormElement;
    const email = fieldOf(form, 'email').toLowerCase();
    const password = fieldOf(form, 'password', false);
    if (!email || !password) {
      this.problem.set({ key: 'auth.signIn.failed', params: {} });
      return;
    }
    this.busy.set(true);
    this.problem.set(null);
    const result = await this.api.signIn(
      email,
      password,
      Boolean(new FormData(form).get('remember')),
    );
    this.busy.set(false);
    if (!result.ok) {
      this.problem.set(result.problem);
      return;
    }
    const volver = safeReturnUrl(this.volver());
    switch (result.value.kind) {
      case 'signedIn':
        await this.router.navigateByUrl(volver);
        return;
      case 'secondFactor':
        await this.router.navigate(['/iniciar-sesion/codigo'], { queryParams: { volver } });
        return;
      case 'verifyEmail':
        // FR-01-003: the server already emailed a new code.
        await this.router.navigate(['/verificar-correo'], {
          queryParams: { correo: email, volver },
        });
    }
  }
}
