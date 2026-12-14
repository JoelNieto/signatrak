import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import {
  describeError,
  SessionState,
  TemplateCommands,
  type TemplateRolePatchInput,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  InputDirective,
  signerTone,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS, type RecipientType } from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import { Confirmation } from '../editor/confirm';
import type { TemplateDetail, TemplateRole } from './template-model';

/** Template step 2 — Roles (FR-05-010..013): people are named only when the template is used. */
@Component({
  selector: 'st-roles-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, InputDirective, TranslatePipe],
  template: `
    <section class="flex flex-col gap-6">
      <label class="flex items-center gap-2 text-label">
        <input
          type="checkbox"
          class="size-5 accent-brand focus-ring"
          [checked]="template().routingEnabled"
          (change)="toggleRouting($event)"
        />
        {{ 'action.setRoutingOrder' | t }}
      </label>
      <p class="text-body-sm text-ink-muted">
        {{ (template().routingEnabled ? 'recipients.routingHelp' : 'recipients.routingOff') | t }}
      </p>

      @if (template().roles.length === 0) {
        <p class="text-ink-muted">{{ 'templates.roles.empty' | t }}</p>
      }

      <ul class="flex flex-col gap-3">
        @for (r of sorted(); track r.id; let i = $index) {
          <li class="flex flex-col gap-3 rounded-lg border border-line p-4" data-role>
            <div class="grid gap-3 md:grid-cols-12 md:items-end">
              @if (template().routingEnabled) {
                <label class="flex flex-col gap-1 md:col-span-1">
                  <span class="text-label">{{ 'recipients.order' | t }}</span>
                  <input
                    stInput
                    type="number"
                    min="1"
                    [max]="maxRoles"
                    [value]="r.routingOrder"
                    (change)="patch(r, { routingOrder: +$any($event.target).value })"
                  />
                </label>
              }
              <label class="flex flex-col gap-1 md:col-span-4">
                <span class="flex items-center gap-2 text-label">
                  @if (r.type === 'signer') {
                    <span
                      class="inline-flex size-5 items-center justify-center rounded-pill text-caption"
                      [class]="tone(r).badge"
                      aria-hidden="true"
                      >{{ i + 1 }}</span
                    >
                  }
                  {{ 'templates.roles.name' | t }}
                </span>
                <input
                  stInput
                  [attr.maxlength]="maxRoleName"
                  [value]="r.name"
                  (change)="patch(r, { name: $any($event.target).value })"
                />
              </label>
              <label class="flex flex-col gap-1 md:col-span-3">
                <span class="text-label">{{ 'recipients.type' | t }}</span>
                <select
                  stInput
                  [value]="r.type"
                  (change)="patch(r, { type: $any($event.target).value })"
                >
                  <option value="signer">{{ 'recipient.type.signer' | t }}</option>
                  <option value="cc">{{ 'recipient.type.cc' | t }}</option>
                </select>
              </label>
              @if (r.type === 'signer') {
                <label class="flex flex-col gap-1 md:col-span-3">
                  <span class="text-label">{{ 'recipients.verification' | t }}</span>
                  <select
                    stInput
                    [value]="r.verificationMethod"
                    (change)="patch(r, { verificationMethod: $any($event.target).value })"
                  >
                    <option value="email">{{ 'recipients.verification.email' | t }}</option>
                    @if (smsAvailable() || r.verificationMethod === 'sms') {
                      <option value="sms">{{ 'recipients.verification.sms' | t }}</option>
                    }
                  </select>
                </label>
              }
              <div class="flex justify-end md:col-span-1">
                <button stButton variant="quiet" size="sm" type="button" (click)="askRemove(r)">
                  {{ 'action.remove' | t }}
                </button>
              </div>
            </div>
            <p class="text-caption text-ink-muted">
              {{ 'templates.roles.key' | t: { clave: r.key } }}
            </p>

            <!-- FR-05-011: an optional fixed person. -->
            <details class="rounded-md bg-surface-sunken p-3" [open]="!!r.fixedEmail">
              <summary class="cursor-pointer text-label focus-ring">
                {{ 'templates.roles.fixed' | t }}
                @if (r.fixedEmail) {
                  <span class="text-ink-muted">· {{ r.fixedName }} ({{ r.fixedEmail }})</span>
                }
              </summary>
              <form
                class="mt-3 grid gap-3 md:grid-cols-12 md:items-end"
                (submit)="saveFixed($event, r)"
              >
                <p class="text-caption text-ink-muted md:col-span-12">
                  {{ 'templates.roles.fixedHelp' | t }}
                </p>
                <label class="flex flex-col gap-1 md:col-span-4">
                  <span class="text-label">{{ 'templates.roles.fixedName' | t }}</span>
                  <input stInput name="fixedName" [value]="r.fixedName ?? ''" />
                </label>
                <label class="flex flex-col gap-1 md:col-span-4">
                  <span class="text-label">{{ 'templates.roles.fixedEmail' | t }}</span>
                  <input stInput name="fixedEmail" type="email" [value]="r.fixedEmail ?? ''" />
                </label>
                <label class="flex flex-col gap-1 md:col-span-4">
                  <span class="text-label">{{ 'templates.roles.fixedPhone' | t }}</span>
                  <input stInput name="fixedPhone" type="tel" [value]="r.fixedPhone ?? ''" />
                </label>
                <div class="flex flex-wrap justify-end gap-2 md:col-span-12">
                  @if (r.fixedEmail) {
                    <button
                      stButton
                      variant="quiet"
                      size="sm"
                      type="button"
                      (click)="patch(r, { fixedName: null, fixedEmail: null, fixedPhone: null })"
                    >
                      {{ 'templates.roles.clearFixed' | t }}
                    </button>
                  }
                  <button stButton variant="secondary" size="sm" type="submit">
                    {{ 'templates.roles.saveFixed' | t }}
                  </button>
                </div>
              </form>
            </details>
          </li>
        }
      </ul>

      <form
        class="grid gap-3 rounded-lg border border-dashed border-line-control p-4 md:grid-cols-12 md:items-end"
        (submit)="add($event)"
      >
        <label class="flex flex-col gap-1 md:col-span-5">
          <span class="text-label">{{ 'templates.roles.name' | t }}</span>
          <input
            stInput
            name="name"
            required
            autocomplete="off"
            [attr.maxlength]="maxRoleName"
            [placeholder]="'templates.roles.namePlaceholder' | t"
          />
        </label>
        <label class="flex flex-col gap-1 md:col-span-4">
          <span class="text-label">{{ 'recipients.type' | t }}</span>
          <select stInput name="type">
            <option value="signer">{{ 'recipient.type.signer' | t }}</option>
            <option value="cc">{{ 'recipient.type.cc' | t }}</option>
          </select>
        </label>
        <div class="md:col-span-3">
          <button
            stButton
            variant="secondary"
            type="submit"
            class="w-full"
            [disabled]="full()"
            [loading]="adding()"
          >
            {{ 'templates.roles.add' | t }}
          </button>
        </div>
      </form>

      @if (error()) {
        <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
      }
    </section>

    <st-dialog
      [open]="!!confirmation.pending()"
      [heading]="'stepper.roles' | t"
      (closed)="confirmation.cancel()"
    >
      <p>{{ confirmation.pending()?.message }}</p>
      <div class="flex justify-end gap-2">
        <button stButton variant="secondary" type="button" (click)="confirmation.cancel()">
          {{ 'action.cancel' | t }}
        </button>
        <button
          stButton
          variant="danger"
          type="button"
          [loading]="confirmation.busy()"
          (click)="confirmation.confirm()"
        >
          {{ confirmation.pending()?.confirmLabel }}
        </button>
      </div>
    </st-dialog>
  `,
})
export class RolesStep {
  readonly template = input.required<TemplateDetail>();

  protected readonly maxRoles = LIMITS.maxRecipientsPerEnvelope;
  protected readonly maxRoleName = LIMITS.maxRoleNameLength;
  protected readonly error = signal<string | null>(null);
  protected readonly adding = signal(false);
  protected readonly confirmation = new Confirmation();

  private readonly session = inject(SessionState);
  private readonly commands = inject(TemplateCommands);

  protected readonly smsAvailable = computed(() => !!this.session.member()?.smsAvailable);
  protected readonly full = computed(
    () => this.template().roles.length >= LIMITS.maxRecipientsPerEnvelope,
  );
  protected readonly sorted = computed(() =>
    [...this.template().roles].sort((a, b) =>
      this.template().routingEnabled ? a.routingOrder - b.routingOrder : 0,
    ),
  );

  protected tone(r: TemplateRole) {
    return signerTone(r.colour);
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    this.adding.set(true);
    const ok = await this.attempt(() =>
      this.commands.addRole(this.template().id, {
        name: String(data.get('name') ?? ''),
        type: String(data.get('type') ?? 'signer') as RecipientType,
      }),
    );
    this.adding.set(false);
    if (ok) form.reset();
  }

  protected patch(r: TemplateRole, change: TemplateRolePatchInput): Promise<boolean> {
    return this.attempt(() => this.commands.updateRole(this.template().id, r.id, change));
  }

  protected saveFixed(event: Event, r: TemplateRole): Promise<boolean> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const value = (k: string) => String(data.get(k) ?? '').trim() || null;
    return this.patch(r, {
      fixedName: value('fixedName'),
      fixedEmail: value('fixedEmail'),
      fixedPhone: value('fixedPhone'),
    });
  }

  protected toggleRouting(event: Event): Promise<boolean> {
    const routingEnabled = (event.target as HTMLInputElement).checked;
    return this.attempt(() => this.commands.update(this.template().id, { routingEnabled }));
  }

  protected askRemove(r: TemplateRole): void {
    this.confirmation.ask(
      translate('templates.roles.removeConfirm', { nombre: r.name }),
      translate('action.remove'),
      async () =>
        void (await this.attempt(() => this.commands.removeRole(this.template().id, r.id))),
    );
  }

  private async attempt(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      this.error.set(null);
      return true;
    } catch (error) {
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
      return false;
    }
  }
}
