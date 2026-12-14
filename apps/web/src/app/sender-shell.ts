import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import {
  AccountSecurity,
  describeError,
  MemberSession,
  OrganizationAdmin,
  type ErrorMessage,
} from '@signatrak/web/data-access';
import { ButtonDirective, DialogComponent, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { LIMITS } from '@signatrak/shared/domain';
import { NotificationBell } from './notification-bell';

/** App bar for members (tú). The signer ceremony has its own layout. */
@Component({
  selector: 'st-sender-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    DialogComponent,
    InputDirective,
    NotificationBell,
    RouterLink,
    RouterOutlet,
    TranslatePipe,
  ],
  template: `
    <header class="border-b border-line bg-surface">
      <div class="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <!-- Final artwork only (design system: never retype the wordmark). See public/logos/README.md. -->
        <a routerLink="/" class="focus-ring rounded-sm">
          <img
            src="/logos/signatrak-horizontal-color.svg"
            alt="SignaTrak"
            height="28"
            class="h-7 w-auto dark:hidden"
          />
          <img
            src="/logos/signatrak-horizontal-on-dark.svg"
            alt="SignaTrak"
            height="28"
            class="hidden h-7 w-auto dark:block"
          />
        </a>
        @if (member(); as m) {
          <div class="ml-auto flex items-center gap-3">
            @if (m.organizations.length > 1) {
              <label class="sr-only" for="st-org-switch">{{
                'shell.switchOrganization' | t
              }}</label>
              <select
                stInput
                id="st-org-switch"
                class="hidden max-w-56 sm:block"
                [title]="'shell.switchOrganization' | t"
                [disabled]="switching()"
                (change)="switchTo($event)"
              >
                @for (o of m.organizations; track o.id) {
                  <option [value]="o.id" [selected]="o.id === m.activeOrganizationId">
                    {{ o.name }}
                  </option>
                }
              </select>
            }
            <button
              stButton
              variant="quiet"
              size="sm"
              type="button"
              class="max-sm:hidden"
              (click)="creating.set(true)"
              data-new-organization
            >
              {{ 'shell.newOrganization' | t }}
            </button>
            <st-notification-bell />
            <a stButton variant="quiet" size="sm" routerLink="/plantillas" class="max-sm:hidden">
              {{ 'shell.templates' | t }}
            </a>
            <a stButton variant="quiet" size="sm" routerLink="/organizacion/miembros">
              {{ 'shell.organization' | t }}
            </a>
            <a
              routerLink="/perfil"
              class="hidden rounded-sm text-right focus-ring sm:block"
              [title]="'shell.profile' | t"
            >
              <p class="text-label" data-member-name>{{ m.name }}</p>
              @if (organizationName(); as org) {
                @if (m.organizations.length === 1) {
                  <p class="text-caption text-ink-muted">{{ org }}</p>
                }
              }
            </a>
            <a stButton variant="quiet" size="sm" routerLink="/perfil" class="sm:hidden">
              {{ 'shell.profile' | t }}
            </a>
            <button
              stButton
              variant="secondary"
              size="sm"
              type="button"
              [loading]="signingOut()"
              (click)="signOut()"
            >
              {{ 'auth.signOut' | t }}
            </button>
          </div>
        }
      </div>
    </header>
    <main>
      <router-outlet />
    </main>
    <st-dialog
      [open]="creating()"
      [heading]="'org.create.title' | t"
      (closed)="creating.set(false)"
    >
      <form class="flex flex-col gap-3" (submit)="createOrganization($event)" novalidate>
        <label for="st-new-org" class="text-label">{{ 'org.settings.name' | t }}</label>
        <input
          stInput
          id="st-new-org"
          name="name"
          autocomplete="organization"
          [attr.maxlength]="nameMax"
        />
        <p class="text-caption text-ink-muted">{{ 'org.create.hint' | t }}</p>
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (createProblem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <div class="flex justify-end gap-2">
          <button stButton variant="quiet" type="button" (click)="creating.set(false)">
            {{ 'org.cancel' | t }}
          </button>
          <button stButton type="submit" [loading]="switching()">
            {{ 'org.create.submit' | t }}
          </button>
        </div>
      </form>
    </st-dialog>
  `,
})
export class SenderShell {
  private readonly session = inject(MemberSession);
  private readonly router = inject(Router);
  private readonly security = inject(AccountSecurity);
  private readonly organizations = inject(OrganizationAdmin);

  protected readonly nameMax = LIMITS.maxOrganizationNameLength;
  protected readonly creating = signal(false);
  protected readonly createProblem = signal<ErrorMessage | null>(null);

  protected readonly member = this.session.member;
  protected readonly signingOut = signal(false);
  protected readonly switching = signal(false);
  protected readonly organizationName = computed(() => {
    const m = this.member();
    return m?.organizations.find((o) => o.id === m.activeOrganizationId)?.name ?? null;
  });

  /** FR-01-015. */
  protected async signOut(): Promise<void> {
    this.signingOut.set(true);
    await this.session.signOut();
    this.signingOut.set(false);
    await this.router.navigateByUrl('/iniciar-sesion');
  }

  /** FR-01-040: the server checks the membership; then every page reloads its data. */
  protected async switchTo(event: Event): Promise<void> {
    const organizationId = (event.target as HTMLSelectElement).value;
    this.switching.set(true);
    try {
      await this.security.switchOrganization(organizationId);
      location.assign('/');
    } catch {
      this.switching.set(false);
      location.reload();
    }
  }

  /** FR-02-020: the new organization, with this member as Owner, becomes active. */
  protected async createOrganization(event: Event): Promise<void> {
    event.preventDefault();
    const name = String(new FormData(event.target as HTMLFormElement).get('name') ?? '').trim();
    if (!name) {
      this.createProblem.set({
        key: 'error.organizationNameLength',
        params: { max: this.nameMax },
      });
      return;
    }
    this.switching.set(true);
    this.createProblem.set(null);
    try {
      const org = await this.organizations.create(name);
      await this.security.switchOrganization(org.id);
      location.assign('/');
    } catch (error) {
      this.createProblem.set(describeError(error));
      this.switching.set(false);
    }
  }
}
