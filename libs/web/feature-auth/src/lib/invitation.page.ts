import { ChangeDetectionStrategy, Component, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';
import { AuthApi, type AcceptOutcome, type InvitationPreview } from './auth-api';
import { AuthLayout } from './auth-layout';
import { fieldOf, PASSWORD_MAX, PASSWORD_MIN } from './form-field';

type State =
  | { kind: 'loading' }
  | { kind: 'expired' }
  | { kind: 'error' }
  | { kind: 'ready'; invitation: InvitationPreview }
  | { kind: 'wrongAccount'; email: string };

/**
 * "Únete a la organización" at /invitacion/{token} (FR-02-002, FR-02-003,
 * FR-02-006). Outside the sender shell, like the other account screens.
 */
@Component({
  selector: 'st-invitation-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout, ButtonDirective, InputDirective, TranslatePipe],
  template: `
    <st-auth-layout heading="org.join.title">
      @switch (state().kind) {
        @case ('loading') {
          <p class="mt-3 text-body text-ink-muted" role="status">{{ 'org.join.loading' | t }}</p>
        }
        @case ('expired') {
          <p class="mt-3 text-body" role="alert" data-expired>{{ 'org.invite.expired' | t }}</p>
        }
        @case ('error') {
          <p class="mt-3 text-body text-danger" role="alert">{{ 'auth.error' | t }}</p>
        }
        @case ('wrongAccount') {
          <p class="mt-3 text-body" role="alert" data-wrong-account>
            {{ 'org.invite.wrongAccount' | t: { email: wrongEmail() } }}
          </p>
          <button
            stButton
            variant="secondary"
            type="button"
            class="mt-6"
            [loading]="busy()"
            (click)="signOut()"
          >
            {{ 'auth.signOut' | t }}
          </button>
        }
        @case ('ready') {
          @if (invitation(); as inv) {
            <p class="mt-3 text-body">
              {{ 'org.join.intro' | t: { organizacion: inv.organizationName, email: inv.email } }}
            </p>
            @if (inv.accountExists) {
              <p class="mt-2 text-body-sm text-ink-muted">{{ 'org.join.haveAccount' | t }}</p>
              <p class="mt-4 min-h-5 text-body-sm text-danger" role="alert">
                @if (problem(); as p) {
                  {{ p.key | t: p.params }}
                }
              </p>
              <button stButton size="lg" type="button" [loading]="busy()" (click)="accept()">
                {{ 'org.join.accept' | t }}
              </button>
            } @else {
              <form class="mt-6 flex flex-col gap-4" (submit)="create($event)" novalidate>
                <div class="flex flex-col gap-1">
                  <label for="st-inv-name" class="text-label">{{ 'auth.field.name' | t }}</label>
                  <input
                    stInput
                    id="st-inv-name"
                    name="name"
                    autocomplete="name"
                    maxlength="120"
                    [attr.aria-invalid]="nameInvalid() ? true : null"
                    aria-describedby="st-inv-name-error"
                  />
                  <p id="st-inv-name-error" class="text-body-sm text-danger">
                    @if (nameInvalid()) {
                      {{ 'auth.field.required' | t }}
                    }
                  </p>
                </div>
                <div class="flex flex-col gap-1">
                  <label for="st-inv-email" class="text-label">{{ 'auth.field.email' | t }}</label>
                  <input stInput id="st-inv-email" [value]="inv.email" readonly />
                </div>
                <div class="flex flex-col gap-1">
                  <label for="st-inv-password" class="text-label">{{
                    'auth.field.password' | t
                  }}</label>
                  <input
                    stInput
                    id="st-inv-password"
                    name="password"
                    type="password"
                    autocomplete="new-password"
                    [attr.maxlength]="max"
                    [attr.aria-invalid]="passwordInvalid() ? true : null"
                    aria-describedby="st-inv-password-hint"
                  />
                  <p
                    id="st-inv-password-hint"
                    class="text-caption"
                    [class.text-danger]="passwordInvalid()"
                    [class.text-ink-muted]="!passwordInvalid()"
                  >
                    {{ 'auth.password.hint' | t }}
                  </p>
                </div>
                <p class="min-h-5 text-body-sm text-danger" role="alert">
                  @if (problem(); as p) {
                    {{ p.key | t: p.params }}
                  }
                </p>
                <button stButton size="lg" type="submit" [loading]="busy()">
                  {{ 'org.join.create' | t }}
                </button>
              </form>
            }
          }
        }
      }
    </st-auth-layout>
  `,
})
export class InvitationPage implements OnInit {
  private readonly api = inject(AuthApi);
  private readonly router = inject(Router);

  /** The route's `:token`. */
  readonly token = input.required<string>();

  protected readonly max = PASSWORD_MAX;
  protected readonly state = signal<State>({ kind: 'loading' });
  protected readonly busy = signal(false);
  protected readonly nameInvalid = signal(false);
  protected readonly passwordInvalid = signal(false);
  protected readonly problem = signal<{ key: MessageKey; params: MessageParams } | null>(null);

  protected invitation(): InvitationPreview | null {
    const s = this.state();
    return s.kind === 'ready' ? s.invitation : null;
  }

  protected wrongEmail(): string {
    const s = this.state();
    return s.kind === 'wrongAccount' ? s.email : '';
  }

  async ngOnInit(): Promise<void> {
    const found = await this.api.invitation(this.token());
    if (found === 'error') this.state.set({ kind: 'error' });
    else if (!found) this.state.set({ kind: 'expired' });
    else this.state.set({ kind: 'ready', invitation: found });
  }

  /** Existing account: accept if signed in, else sign in and come back here. */
  protected async accept(): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    await this.after(await this.api.acceptInvitation(this.token()));
    this.busy.set(false);
  }

  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const form = event.target as HTMLFormElement;
    const name = fieldOf(form, 'name');
    const password = fieldOf(form, 'password', false);
    this.nameInvalid.set(!name);
    this.passwordInvalid.set(password.length < PASSWORD_MIN || password.length > PASSWORD_MAX);
    if (this.nameInvalid() || this.passwordInvalid()) return;
    this.busy.set(true);
    this.problem.set(null);
    await this.after(await this.api.acceptInvitation(this.token(), { name, password }));
    this.busy.set(false);
  }

  protected async signOut(): Promise<void> {
    this.busy.set(true);
    await this.api.signOut();
    this.busy.set(false);
    await this.router.navigate(['/iniciar-sesion'], {
      queryParams: { volver: `/invitacion/${this.token()}` },
    });
  }

  /** FR-02-003: a full load, so the shell reads the new active organization. */
  protected openApp(path: string): void {
    location.assign(path);
  }

  private async after(outcome: AcceptOutcome): Promise<void> {
    switch (outcome.kind) {
      case 'joined':
        this.openApp('/');
        return;
      case 'signIn':
      case 'accountExists':
        await this.router.navigate(['/iniciar-sesion'], {
          queryParams: { volver: `/invitacion/${this.token()}` },
        });
        return;
      case 'expired':
        this.state.set({ kind: 'expired' });
        return;
      case 'wrongAccount':
        this.state.set({ kind: 'wrongAccount', email: outcome.email });
        return;
      case 'problem':
        this.problem.set(outcome.problem);
    }
  }
}
