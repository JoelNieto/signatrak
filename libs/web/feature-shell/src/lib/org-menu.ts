import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { LIMITS } from '@signatrak/shared/domain';
import { isMessageKey } from '@signatrak/shared/i18n';
import {
  AccountSecurity,
  describeError,
  MemberSession,
  OrganizationAdmin,
  type ErrorMessage,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  TranslatePipe,
} from '@signatrak/web/ui';
import { activeOrganization, initials } from './active-organization';

/**
 * The active organization and the switcher (FR-01-040), with "Nueva
 * organización" (FR-02-020). `full` in the sidebar, `compact` in the rail,
 * `bar` in the phone's top bar.
 */
@Component({
  selector: 'st-org-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    DialogComponent,
    IconComponent,
    InputDirective,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    TranslatePipe,
  ],
  template: `
    @if (member(); as m) {
      <st-menu
        [label]="'shell.yourOrganizations' | t"
        [placement]="variant() === 'compact' ? 'side' : 'below-start'"
        panelClass="w-64"
      >
        <button
          stMenuTrigger
          type="button"
          class="flex w-full items-center gap-2 rounded-md text-left focus-ring hover:bg-surface-sunken disabled:opacity-50"
          [class]="
            variant() === 'compact'
              ? 'size-10 justify-center'
              : variant() === 'bar'
                ? 'h-10 max-w-48 px-2'
                : 'h-12 border border-line px-2'
          "
          [disabled]="switching()"
          [attr.aria-label]="'shell.organizationMenu' | t: { nombre: org()?.name ?? '' }"
          [title]="variant() === 'compact' ? (org()?.name ?? '') : ''"
          data-org-menu
        >
          <span
            class="grid size-8 shrink-0 place-items-center rounded-sm bg-brand-subtle text-caption text-brand"
            aria-hidden="true"
            >{{ orgInitials() }}</span
          >
          @if (variant() !== 'compact') {
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-label">{{ org()?.name }}</span>
              @if (variant() === 'full' && roleKey(); as r) {
                <span class="truncate text-caption text-ink-muted">{{ r | t }}</span>
              }
            </span>
            <st-icon name="chevrons-up-down" class="text-ink-muted" />
          }
        </button>
        <p class="px-3 pt-2 pb-1 text-caption text-ink-muted" aria-hidden="true">
          {{ 'shell.yourOrganizations' | t }}
        </p>
        @for (o of m.organizations; track o.id) {
          <button
            stMenuItem
            type="button"
            [attr.aria-current]="o.id === m.activeOrganizationId ? 'true' : null"
            (click)="switchTo(o.id)"
            data-org-option
          >
            <span class="min-w-0 flex-1 truncate">{{ o.name }}</span>
            @if (o.id === m.activeOrganizationId) {
              <st-icon name="check" class="text-brand" />
            }
          </button>
        }
        <hr class="my-1 border-line" />
        <button stMenuItem type="button" (click)="openCreate()" data-new-organization>
          <st-icon name="plus" />
          {{ 'shell.newOrganization' | t }}
        </button>
      </st-menu>
    }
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
export class OrgMenu {
  readonly variant = input<'full' | 'compact' | 'bar'>('full');

  private readonly session = inject(MemberSession);
  private readonly security = inject(AccountSecurity);
  private readonly organizations = inject(OrganizationAdmin);

  protected readonly nameMax = LIMITS.maxOrganizationNameLength;
  protected readonly member = this.session.member;
  protected readonly org = computed(() => activeOrganization(this.member()));
  protected readonly orgInitials = computed(() => initials(this.org()?.name ?? ''));
  protected readonly roleKey = computed(() => {
    const key = `org.role.${this.org()?.role}`;
    return isMessageKey(key) ? key : null;
  });

  protected readonly creating = signal(false);
  protected readonly createProblem = signal<ErrorMessage | null>(null);
  protected readonly switching = signal(false);

  protected openCreate(): void {
    this.createProblem.set(null);
    this.creating.set(true);
  }

  /** FR-01-040: the server checks the membership; then every page reloads its data. */
  protected async switchTo(organizationId: string): Promise<void> {
    if (organizationId === this.member()?.activeOrganizationId) return;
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
