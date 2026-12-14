import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';
import { AuthApi } from './auth-api';
import { AuthLayout } from './auth-layout';
import { fieldOf, looksLikeEmail, PASSWORD_MAX, PASSWORD_MIN } from './form-field';

type Field = 'name' | 'email' | 'password' | 'organizationName' | 'terms';

/**
 * Crear cuenta (FR-01-001, FR-01-004). The next screen is the same "check
 * your email" whether or not the address already had an account (BR-01-04).
 */
@Component({
  selector: 'st-sign-up-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout, ButtonDirective, InputDirective, RouterLink, TranslatePipe],
  template: `
    <st-auth-layout heading="auth.signUp.title">
      <p class="mt-2 text-body text-ink-muted">{{ 'auth.signUp.intro' | t }}</p>
      <form class="mt-6 flex flex-col gap-4" (submit)="submit($event)" novalidate>
        <div class="flex flex-col gap-1">
          <label for="st-su-name" class="text-label">{{ 'auth.field.name' | t }}</label>
          <input
            stInput
            id="st-su-name"
            name="name"
            autocomplete="name"
            maxlength="120"
            [attr.aria-invalid]="invalid('name')"
            aria-describedby="st-su-name-error"
          />
          <p id="st-su-name-error" class="text-body-sm text-danger">
            @if (invalid('name')) {
              {{ 'auth.field.required' | t }}
            }
          </p>
        </div>
        <div class="flex flex-col gap-1">
          <label for="st-su-email" class="text-label">{{ 'auth.field.email' | t }}</label>
          <input
            stInput
            id="st-su-email"
            name="email"
            type="email"
            autocomplete="email"
            [attr.aria-invalid]="invalid('email')"
            aria-describedby="st-su-email-error"
          />
          <p id="st-su-email-error" class="text-body-sm text-danger">
            @if (invalid('email')) {
              {{ 'auth.field.emailInvalid' | t }}
            }
          </p>
        </div>
        <div class="flex flex-col gap-1">
          <label for="st-su-password" class="text-label">{{ 'auth.field.password' | t }}</label>
          <input
            stInput
            id="st-su-password"
            name="password"
            type="password"
            autocomplete="new-password"
            [attr.maxlength]="max"
            [attr.aria-invalid]="invalid('password')"
            aria-describedby="st-su-password-hint"
          />
          <p
            id="st-su-password-hint"
            class="text-caption"
            [class.text-danger]="invalid('password')"
            [class.text-ink-muted]="!invalid('password')"
          >
            {{ 'auth.password.hint' | t }}
          </p>
        </div>
        <div class="flex flex-col gap-1">
          <label for="st-su-org" class="text-label">{{ 'auth.field.organization' | t }}</label>
          <input
            stInput
            id="st-su-org"
            name="organizationName"
            autocomplete="organization"
            maxlength="120"
            [attr.aria-invalid]="invalid('organizationName')"
            aria-describedby="st-su-org-error"
          />
          <p id="st-su-org-error" class="text-body-sm text-danger">
            @if (invalid('organizationName')) {
              {{ 'auth.field.required' | t }}
            }
          </p>
        </div>
        <div class="flex flex-col gap-1">
          <label class="flex items-start gap-2 text-body-sm">
            <input
              type="checkbox"
              name="terms"
              class="mt-1 size-4 focus-ring"
              [attr.aria-invalid]="invalid('terms')"
            />
            <span>{{ 'auth.signUp.terms' | t }}</span>
          </label>
          @if (invalid('terms')) {
            <p class="text-body-sm text-danger">{{ 'auth.signUp.termsRequired' | t }}</p>
          }
        </div>
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (problem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <button stButton size="lg" type="submit" [loading]="busy()">
          {{ 'auth.signUp.submit' | t }}
        </button>
      </form>
      <p class="mt-6 text-body-sm text-ink-muted">
        {{ 'auth.signUp.haveAccount' | t }}
        <a routerLink="/iniciar-sesion" class="text-brand underline focus-ring">
          {{ 'auth.signIn.submit' | t }}
        </a>
      </p>
    </st-auth-layout>
  `,
})
export class SignUpPage {
  private readonly api = inject(AuthApi);
  private readonly router = inject(Router);

  protected readonly max = PASSWORD_MAX;
  protected readonly busy = signal(false);
  protected readonly errors = signal<ReadonlySet<Field>>(new Set());
  protected readonly problem = signal<{ key: MessageKey; params: MessageParams } | null>(null);

  protected invalid(field: Field): true | null {
    return this.errors().has(field) ? true : null;
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const form = event.target as HTMLFormElement;
    const input = {
      name: fieldOf(form, 'name'),
      email: fieldOf(form, 'email').toLowerCase(),
      password: fieldOf(form, 'password', false),
      organizationName: fieldOf(form, 'organizationName'),
    };
    const errors = new Set<Field>();
    if (!input.name) errors.add('name');
    if (!looksLikeEmail(input.email)) errors.add('email');
    if (input.password.length < PASSWORD_MIN || input.password.length > PASSWORD_MAX) {
      errors.add('password');
    }
    if (!input.organizationName) errors.add('organizationName');
    if (!new FormData(form).get('terms')) errors.add('terms');
    this.errors.set(errors);
    this.problem.set(null);
    if (errors.size) return;

    this.busy.set(true);
    const result = await this.api.signUp(input);
    this.busy.set(false);
    if (!result.ok) {
      this.problem.set(result.problem);
      return;
    }
    void this.router.navigate(['/verificar-correo'], { queryParams: { correo: input.email } });
  }
}
