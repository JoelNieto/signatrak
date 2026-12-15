import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  describeError,
  SessionState,
  TemplateCommands,
  type TemplateRolePatchInput,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  signerTone,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS, type RecipientType } from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import { Confirmation } from '../editor/confirm';
import {
  TABLE_ADD,
  TABLE_ADD_CELL,
  TABLE_CELL,
  TABLE_ORDER_CELL,
  TABLE_REMOVE,
} from '../editor/table-cells';
import type { TemplateDetail, TemplateRole } from './template-model';

/** Template step 2 — Roles (FR-05-010..013): people are named only when the template is used. */
@Component({
  selector: 'st-roles-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, IconComponent, InputDirective, TranslatePipe],
  template: `
    <section class="flex flex-col gap-4">
      <!-- w-fit: only the box and its words toggle the order, not the whole row. -->
      <label class="flex w-fit cursor-pointer items-center gap-2 text-label">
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

      <!-- The same editable table as Destinatarios: cells save on change, the last row adds. -->
      <div class="overflow-x-auto rounded-lg border border-line">
        <table class="w-full min-w-[52rem] border-collapse text-body-sm" data-roles-table>
          <thead class="bg-surface-raised text-left text-label text-ink-muted">
            <tr>
              <th
                scope="col"
                class="px-3 py-2 font-medium"
                [class]="template().routingEnabled ? 'w-28' : 'w-16'"
              >
                {{ (template().routingEnabled ? 'recipients.order' : 'recipients.number') | t }}
              </th>
              <th scope="col" class="px-1 py-2 font-medium">{{ 'templates.roles.name' | t }}</th>
              <th scope="col" class="w-32 px-1 py-2 font-medium">{{ 'recipients.type' | t }}</th>
              <th scope="col" class="w-44 px-1 py-2 font-medium">
                {{ 'recipients.verification' | t }}
              </th>
              <th scope="col" class="px-1 py-2 font-medium">{{ 'templates.roles.fixed' | t }}</th>
              <!-- FR-05-012: the stable key the API fills roles by. -->
              <th scope="col" class="w-32 px-2 py-2 font-medium">
                {{ 'templates.roles.keyColumn' | t }}
              </th>
              <th scope="col" class="w-12 px-1 py-2">
                <span class="sr-only">{{ 'recipients.actions' | t }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            @if (template().roles.length === 0) {
              <tr class="border-t border-line">
                <td colspan="7" class="px-3 py-4 text-ink-muted">
                  {{ 'templates.roles.empty' | t }}
                </td>
              </tr>
            }
            @for (r of sorted(); track r.id) {
              <tr class="border-t border-line align-middle" data-role [attr.data-role-id]="r.id">
                <td class="px-3 py-1">
                  <span class="flex items-center gap-2">
                    @if (r.type === 'signer') {
                      <span
                        class="inline-flex size-6 shrink-0 items-center justify-center rounded-pill text-caption"
                        [class]="tone(r).badge"
                        aria-hidden="true"
                        >{{ signerNumber(r) }}</span
                      >
                    } @else {
                      <span class="inline-block size-6 shrink-0" aria-hidden="true"></span>
                    }
                    @if (template().routingEnabled) {
                      <input
                        [class]="orderCell"
                        type="number"
                        min="1"
                        [max]="maxRoles"
                        [value]="r.routingOrder"
                        [attr.aria-label]="label('recipients.order', r)"
                        (change)="patch(r, { routingOrder: +$any($event.target).value })"
                      />
                    }
                  </span>
                </td>
                <td class="px-1 py-1">
                  <input
                    [class]="cell"
                    [attr.maxlength]="maxRoleName"
                    [value]="r.name"
                    [attr.aria-label]="label('templates.roles.name', r)"
                    (change)="patch(r, { name: $any($event.target).value })"
                  />
                </td>
                <td class="px-1 py-1">
                  <select
                    [class]="cell"
                    [value]="r.type"
                    [attr.aria-label]="label('recipients.type', r)"
                    (change)="patch(r, { type: $any($event.target).value })"
                  >
                    <option value="signer">{{ 'recipient.type.signer' | t }}</option>
                    <option value="cc">{{ 'recipient.type.cc' | t }}</option>
                  </select>
                </td>
                <td class="px-1 py-1">
                  @if (r.type === 'signer') {
                    <select
                      [class]="cell"
                      [value]="r.verificationMethod"
                      [attr.aria-label]="label('recipients.verification', r)"
                      (change)="patch(r, { verificationMethod: $any($event.target).value })"
                    >
                      <option value="email">{{ 'recipients.verification.email' | t }}</option>
                      @if (smsAvailable() || r.verificationMethod === 'sms') {
                        <option value="sms">{{ 'recipients.verification.sms' | t }}</option>
                      }
                    </select>
                  } @else {
                    <span class="px-2 text-ink-muted">{{ 'recipients.noVerification' | t }}</span>
                  }
                </td>
                <td class="px-1 py-1">
                  <!--
                    FR-05-011: name and email go together, so the fixed person is edited in one
                    small form instead of cell by cell.
                  -->
                  <button
                    type="button"
                    class="flex h-10 w-full min-w-0 items-center gap-2 rounded-sm border border-transparent px-2 text-left hover:border-line-control focus-ring"
                    [attr.aria-label]="'templates.roles.fixedFor' | t: { rol: r.name }"
                    (click)="openFixed(r)"
                    data-fixed-person
                  >
                    @if (r.fixedEmail) {
                      <st-icon name="user" [size]="16" class="shrink-0 text-ink-muted" />
                      <span class="min-w-0 truncate">
                        {{ r.fixedName }}
                        <span class="text-ink-muted">{{ r.fixedEmail }}</span>
                      </span>
                    } @else {
                      <span class="text-ink-muted">{{ 'templates.roles.fixedNone' | t }}</span>
                    }
                  </button>
                </td>
                <td class="px-2 py-1">
                  <code class="text-code text-ink-muted select-all">{{ r.key }}</code>
                </td>
                <td class="px-1 py-1 text-right">
                  <button
                    type="button"
                    [class]="removeButton"
                    [attr.aria-label]="'templates.roles.removeNamed' | t: { nombre: r.name }"
                    [title]="'action.remove' | t"
                    (click)="askRemove(r)"
                  >
                    <st-icon name="trash" [size]="18" />
                  </button>
                </td>
              </tr>
            }
          </tbody>
          <tfoot>
            <tr class="border-t border-dashed border-line-control bg-surface-raised/50">
              <td class="px-3 py-1 text-ink-muted">
                <st-icon name="plus" [size]="18" />
              </td>
              <td class="px-1 py-1">
                <input
                  #newName
                  [class]="addCell"
                  name="name"
                  form="st-add-role"
                  required
                  autocomplete="off"
                  [attr.maxlength]="maxRoleName"
                  [placeholder]="'templates.roles.namePlaceholder' | t"
                  [attr.aria-label]="'templates.roles.new.name' | t"
                />
              </td>
              <td class="px-1 py-1">
                <select
                  [class]="addCell"
                  name="type"
                  form="st-add-role"
                  [attr.aria-label]="'templates.roles.new.type' | t"
                >
                  <option value="signer">{{ 'recipient.type.signer' | t }}</option>
                  <option value="cc">{{ 'recipient.type.cc' | t }}</option>
                </select>
              </td>
              <td colspan="3"></td>
              <td class="px-1 py-1 text-right">
                <button
                  type="submit"
                  form="st-add-role"
                  [class]="addButton"
                  [attr.aria-label]="'templates.roles.add' | t"
                  [title]="'templates.roles.add' | t"
                  [disabled]="full() || adding()"
                  data-add-role
                >
                  <st-icon name="plus" [size]="18" />
                </button>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <form id="st-add-role" class="hidden" (submit)="add($event)"></form>

      @if (error()) {
        <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
      }
    </section>

    <st-dialog
      [open]="!!fixedRole()"
      [heading]="'templates.roles.fixedFor' | t: { rol: fixedRole()?.name ?? '' }"
      (closed)="editFixed.set(null)"
    >
      @if (fixedRole(); as r) {
        <form class="flex flex-col gap-4" (submit)="saveFixed($event, r)">
          <p class="text-body-sm text-ink-muted">{{ 'templates.roles.fixedHelp' | t }}</p>
          <label class="flex flex-col gap-1">
            <span class="text-label">{{ 'templates.roles.fixedName' | t }}</span>
            <input stInput name="fixedName" [value]="r.fixedName ?? ''" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-label">{{ 'templates.roles.fixedEmail' | t }}</span>
            <input stInput name="fixedEmail" type="email" [value]="r.fixedEmail ?? ''" />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-label">{{ 'templates.roles.fixedPhone' | t }}</span>
            <input stInput name="fixedPhone" type="tel" [value]="r.fixedPhone ?? ''" />
          </label>
          @if (fixedError()) {
            <p class="text-body-sm text-danger" role="alert">{{ fixedError() }}</p>
          }
          <div class="flex flex-wrap justify-end gap-2">
            @if (r.fixedEmail) {
              <button
                stButton
                variant="quiet"
                type="button"
                class="mr-auto"
                (click)="clearFixed(r)"
              >
                {{ 'templates.roles.clearFixed' | t }}
              </button>
            }
            <button stButton variant="secondary" type="button" (click)="editFixed.set(null)">
              {{ 'action.cancel' | t }}
            </button>
            <button stButton type="submit" [loading]="savingFixed()">
              {{ 'templates.roles.saveFixed' | t }}
            </button>
          </div>
        </form>
      }
    </st-dialog>

    <st-dialog
      [open]="!!confirmation.pending()"
      [heading]="confirmation.pending()?.confirmLabel ?? ''"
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
  protected readonly cell = TABLE_CELL;
  protected readonly addCell = TABLE_ADD_CELL;
  protected readonly orderCell = TABLE_ORDER_CELL;
  protected readonly removeButton = TABLE_REMOVE;
  protected readonly addButton = TABLE_ADD;
  /** The role whose fixed person is being edited (FR-05-011). */
  protected readonly editFixed = signal<string | null>(null);
  protected readonly fixedRole = computed(
    () => this.template().roles.find((r) => r.id === this.editFixed()) ?? null,
  );
  protected readonly savingFixed = signal(false);
  protected readonly fixedError = signal<string | null>(null);
  private readonly newName = viewChild<ElementRef<HTMLInputElement>>('newName');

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

  /** Signers are numbered in signing order, as in Campos; Copia roles have no number. */
  private readonly signerNumbers = computed(
    () =>
      new Map(
        [...this.template().roles]
          .filter((r) => r.type === 'signer')
          .sort((a, b) => a.routingOrder - b.routingOrder)
          .map((r, i) => [r.id, i + 1]),
      ),
  );

  protected tone(r: TemplateRole) {
    return signerTone(r.colour);
  }

  protected signerNumber(r: TemplateRole): number {
    return this.signerNumbers().get(r.id) ?? 0;
  }

  /** Each cell's accessible name: the column, then the role. */
  protected label(column: MessageKey, r: TemplateRole): string {
    return `${translate(column)}, ${r.name}`;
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
    if (ok) {
      form.reset();
      // Ready for the next role.
      this.newName()?.nativeElement.focus();
    }
  }

  protected patch(r: TemplateRole, change: TemplateRolePatchInput): Promise<boolean> {
    return this.attempt(() => this.commands.updateRole(this.template().id, r.id, change));
  }

  protected saveFixed(event: Event, r: TemplateRole): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const value = (k: string) => String(data.get(k) ?? '').trim() || null;
    return this.changeFixed(r, {
      fixedName: value('fixedName'),
      fixedEmail: value('fixedEmail'),
      fixedPhone: value('fixedPhone'),
    });
  }

  protected openFixed(r: TemplateRole): void {
    this.fixedError.set(null);
    this.editFixed.set(r.id);
  }

  protected clearFixed(r: TemplateRole): Promise<void> {
    return this.changeFixed(r, { fixedName: null, fixedEmail: null, fixedPhone: null });
  }

  /** Errors stay in the small form, next to what needs fixing. */
  private async changeFixed(r: TemplateRole, change: TemplateRolePatchInput): Promise<void> {
    this.savingFixed.set(true);
    try {
      await this.commands.updateRole(this.template().id, r.id, change);
      this.fixedError.set(null);
      this.editFixed.set(null);
    } catch (error) {
      const m = describeError(error);
      this.fixedError.set(translate(m.key, m.params));
    } finally {
      this.savingFixed.set(false);
    }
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
