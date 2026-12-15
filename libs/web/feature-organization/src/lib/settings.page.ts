import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  describeError,
  MemberSession,
  OrganizationAdmin,
  type ErrorMessage,
  type OrganizationQuery,
} from '@signatrak/web/data-access';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { canManageMembers, LIMITS, type MemberRole } from '@signatrak/shared/domain';

type Organization = OrganizationQuery['organization'];

/**
 * "Configuración de la organización" at /organizacion/configuracion
 * (FR-02-021, FR-02-022). New envelopes start from these values; sent ones
 * keep their own (BR-02-08).
 */
@Component({
  selector: 'st-organization-settings-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, RouterLink, TranslatePipe],
  template: `
    <div class="flex max-w-3xl flex-col gap-5">
      <h2 class="text-heading-md" id="st-org-general">{{ 'org.settings.title' | t }}</h2>
      @if (!manager()) {
        <p class="text-body text-ink-muted" role="status">{{ 'org.settings.adminsOnly' | t }}</p>
      } @else if (org(); as o) {
        <form
          class="flex flex-col gap-5 rounded-lg border border-line bg-surface p-5 sm:p-6"
          (submit)="save($event)"
          novalidate
        >
          <div class="flex flex-col gap-1">
            <label for="st-os-name" class="text-label">{{ 'org.settings.name' | t }}</label>
            <input
              stInput
              id="st-os-name"
              name="name"
              autocomplete="organization"
              [attr.maxlength]="nameMax"
              [value]="o.name"
            />
          </div>
          <div class="flex flex-col gap-1">
            <label for="st-os-expiry" class="text-label">{{ 'org.settings.expiry' | t }}</label>
            <input
              stInput
              id="st-os-expiry"
              name="defaultExpiryDays"
              type="number"
              class="w-32"
              [min]="expiryMin"
              [max]="expiryMax"
              [value]="o.settings.defaultExpiryDays"
              aria-describedby="st-os-expiry-hint"
            />
            <p id="st-os-expiry-hint" class="text-caption text-ink-muted">
              {{ 'org.settings.expiryHint' | t: { min: expiryMin, max: expiryMax } }}
            </p>
          </div>
          <fieldset class="flex flex-col gap-2">
            <legend class="text-label">{{ 'org.settings.reminders' | t }}</legend>
            <label class="flex items-center gap-2 text-body">
              <input
                type="checkbox"
                name="remindersEnabled"
                class="size-4 focus-ring"
                [checked]="o.settings.remindersEnabled"
              />
              {{ 'org.settings.remindersOn' | t }}
            </label>
            <div class="flex items-center gap-2">
              <label for="st-os-interval" class="text-body">{{
                'org.settings.reminderEvery' | t
              }}</label>
              <input
                stInput
                id="st-os-interval"
                name="reminderIntervalDays"
                type="number"
                class="w-24"
                [min]="intervalMin"
                [max]="intervalMax"
                [value]="o.settings.reminderIntervalDays"
              />
              <span class="text-body">{{ 'org.settings.days' | t }}</span>
            </div>
          </fieldset>
          <fieldset class="flex flex-col gap-2">
            <legend class="text-label">{{ 'org.settings.security' | t }}</legend>
            <label class="flex items-start gap-2 text-body">
              <input
                type="checkbox"
                name="requireTwoFactor"
                class="mt-1 size-4 focus-ring"
                [checked]="o.settings.requireTwoFactor"
              />
              <span>
                {{ 'org.settings.requireTwoFactor' | t }}
                <span class="block text-caption text-ink-muted">
                  {{ 'org.settings.requireTwoFactorHint' | t }}
                  <a routerLink="/perfil" class="text-brand underline focus-ring">{{
                    'shell.profile' | t
                  }}</a>
                </span>
              </span>
            </label>
          </fieldset>
          <p class="text-caption text-ink-muted">{{ 'org.settings.newOnly' | t }}</p>
          <p class="min-h-5 text-body-sm" role="status" [class.text-danger]="problem()">
            @if (problem(); as p) {
              {{ p.key | t: p.params }}
            } @else if (saved()) {
              {{ 'org.settings.saved' | t }}
            }
          </p>
          <div>
            <button stButton type="submit" [loading]="busy()">{{ 'org.settings.save' | t }}</button>
          </div>
        </form>
      } @else if (problem(); as p) {
        <p class="text-body-sm text-danger" role="alert">{{ p.key | t: p.params }}</p>
      }
    </div>
  `,
})
export class OrganizationSettingsPage implements OnInit {
  private readonly admin = inject(OrganizationAdmin);
  private readonly session = inject(MemberSession);

  protected readonly nameMax = LIMITS.maxOrganizationNameLength;
  protected readonly expiryMin = LIMITS.minExpiryDays;
  protected readonly expiryMax = LIMITS.maxExpiryDays;
  protected readonly intervalMin = LIMITS.minReminderIntervalDays;
  protected readonly intervalMax = LIMITS.maxOrganizationReminderIntervalDays;

  protected readonly org = signal<Organization | null>(null);
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly problem = signal<ErrorMessage | null>(null);
  protected readonly manager = computed(() => {
    const m = this.session.member();
    const role = m?.organizations.find((o) => o.id === m.activeOrganizationId)?.role;
    return !!role && canManageMembers(role as MemberRole);
  });

  async ngOnInit(): Promise<void> {
    if (!this.manager()) return;
    try {
      this.org.set(await this.admin.organization());
    } catch (error) {
      this.problem.set(describeError(error));
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const number = (name: string) => Number(String(data.get(name) ?? ''));
    this.busy.set(true);
    this.saved.set(false);
    this.problem.set(null);
    try {
      const org = await this.admin.updateSettings({
        name: String(data.get('name') ?? ''),
        defaultExpiryDays: number('defaultExpiryDays'),
        remindersEnabled: data.get('remindersEnabled') === 'on',
        reminderIntervalDays: number('reminderIntervalDays'),
        requireTwoFactor: data.get('requireTwoFactor') === 'on',
      });
      this.org.set(org);
      this.saved.set(true);
      this.session.renameOrganization(org.id, org.name);
    } catch (error) {
      this.problem.set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
