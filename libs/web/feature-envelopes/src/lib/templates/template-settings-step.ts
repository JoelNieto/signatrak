import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { injectQuery } from '@tanstack/angular-query';
import {
  describeError,
  OrganizationAdmin,
  queryKeys,
  TemplateCommands,
  type UpdateTemplateInput,
} from '@signatrak/web/data-access';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { LIMITS } from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import type { TemplateDetail } from './template-model';

/**
 * Template step 4 — Mensaje y ajustes (FR-05-021, FR-05-022). Empty settings
 * take the organization default when the template is used (BR-05-06).
 */
@Component({
  selector: 'st-template-settings-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  template: `
    <div class="flex max-w-3xl flex-col gap-6">
      <section class="flex flex-col gap-4 rounded-lg border border-line p-6">
        <h2 class="text-heading-md">{{ 'review.message' | t }}</h2>
        <label class="flex flex-col gap-1">
          <span class="text-label">{{ 'templates.settings.description' | t }}</span>
          <textarea
            stInput
            rows="2"
            [attr.maxlength]="limits.maxTemplateDescriptionLength"
            [value]="template().description ?? ''"
            (change)="save({ description: $any($event.target).value })"
          ></textarea>
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-label">{{ 'review.subject' | t }}</span>
          <input
            stInput
            [attr.maxlength]="limits.maxSubjectLength"
            [value]="template().defaultSubject ?? ''"
            (change)="save({ subject: $any($event.target).value })"
          />
          <span class="text-caption text-ink-muted">{{
            'templates.settings.subjectHint' | t
          }}</span>
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-label">{{ 'review.messageLabel' | t }}</span>
          <textarea
            stInput
            rows="4"
            [attr.maxlength]="limits.maxMessageLength"
            [value]="template().defaultMessage ?? ''"
            (change)="save({ message: $any($event.target).value })"
          ></textarea>
        </label>
      </section>

      <section class="flex flex-col gap-4 rounded-lg border border-line p-6">
        <h2 class="text-heading-md">{{ 'review.settings' | t }}</h2>

        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-label">{{ 'review.expiryDays' | t }}</legend>
          <label class="flex items-center gap-2 text-body-sm">
            <input
              type="radio"
              name="expiry"
              class="size-5 accent-brand"
              [checked]="template().expiryDays === null"
              (change)="save({ expiryDays: null })"
            />
            {{ 'templates.settings.orgDefault' | t: { valor: orgValue('expiry') } }}
          </label>
          <label class="flex items-center gap-2 text-body-sm">
            <input
              type="radio"
              name="expiry"
              class="size-5 accent-brand"
              [checked]="template().expiryDays !== null"
              (change)="save({ expiryDays: orgExpiry() })"
            />
            {{ 'templates.settings.custom' | t }}
          </label>
          @if (template().expiryDays !== null) {
            <input
              stInput
              type="number"
              class="max-w-32"
              [attr.aria-label]="'review.expiryDays' | t"
              [min]="limits.minExpiryDays"
              [max]="limits.maxExpiryDays"
              [value]="template().expiryDays"
              (change)="save({ expiryDays: +$any($event.target).value })"
            />
          }
        </fieldset>

        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-label">{{ 'review.reminders' | t }}</legend>
          <label class="flex items-center gap-2 text-body-sm">
            <input
              type="radio"
              name="reminders"
              class="size-5 accent-brand"
              [checked]="
                template().reminderEnabled === null && template().reminderIntervalDays === null
              "
              (change)="save({ reminderEnabled: null, reminderIntervalDays: null })"
            />
            {{ 'templates.settings.orgDefault' | t: { valor: orgValue('reminders') } }}
          </label>
          <label class="flex items-center gap-2 text-body-sm">
            <input
              type="radio"
              name="reminders"
              class="size-5 accent-brand"
              [checked]="
                template().reminderEnabled !== null || template().reminderIntervalDays !== null
              "
              (change)="
                save({
                  reminderEnabled: orgSettings()?.remindersEnabled ?? true,
                  reminderIntervalDays: orgSettings()?.reminderIntervalDays ?? 3,
                })
              "
            />
            {{ 'templates.settings.custom' | t }}
          </label>
          @if (template().reminderEnabled !== null || template().reminderIntervalDays !== null) {
            <div class="flex flex-wrap items-end gap-4">
              <label class="flex items-center gap-2 text-label">
                <input
                  type="checkbox"
                  class="size-5 accent-brand"
                  [checked]="template().reminderEnabled ?? false"
                  (change)="save({ reminderEnabled: $any($event.target).checked })"
                />
                {{ 'review.reminders' | t }}
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-label">{{ 'review.reminderInterval' | t }}</span>
                <input
                  stInput
                  type="number"
                  class="max-w-32"
                  [min]="limits.minReminderIntervalDays"
                  [max]="limits.maxReminderIntervalDays"
                  [value]="template().reminderIntervalDays ?? ''"
                  (change)="save({ reminderIntervalDays: +$any($event.target).value || null })"
                />
              </label>
            </div>
          }
        </fieldset>
      </section>

      @if (error()) {
        <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
      }
      <div class="flex justify-end">
        <button stButton type="button" (click)="done.emit()" data-template-done>
          {{ 'templates.editor.done' | t }}
        </button>
      </div>
    </div>
  `,
})
export class TemplateSettingsStep {
  readonly template = input.required<TemplateDetail>();
  /** "Guardar": every change is already saved; this returns to the list. */
  readonly done = output<void>();

  protected readonly limits = LIMITS;
  protected readonly error = signal<string | null>(null);

  private readonly commands = inject(TemplateCommands);
  private readonly organization = inject(OrganizationAdmin);
  private readonly org = injectQuery(() => ({
    queryKey: queryKeys.organization,
    queryFn: () => this.organization.organization(),
    staleTime: 60_000,
  }));
  protected readonly orgSettings = computed(() => this.org.data()?.settings ?? null);
  protected readonly orgExpiry = computed(() => this.orgSettings()?.defaultExpiryDays ?? 30);

  protected orgValue(kind: 'expiry' | 'reminders'): string {
    const s = this.orgSettings();
    if (!s) return '…';
    if (kind === 'expiry') return translate('templates.settings.days', { n: s.defaultExpiryDays });
    return s.remindersEnabled
      ? translate('templates.settings.everyDays', { n: s.reminderIntervalDays })
      : translate('templates.settings.remindersOff');
  }

  protected async save(input: UpdateTemplateInput): Promise<void> {
    try {
      await this.commands.update(this.template().id, input);
      this.error.set(null);
    } catch (error) {
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
    }
  }
}
