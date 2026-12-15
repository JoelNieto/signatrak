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
import { injectQuery } from '@tanstack/angular-query';
import {
  describeError,
  errorReason,
  EnvelopeCommands,
  EnvelopeWorkspaceQueries,
  type RecipientInput,
  type RecipientPatchInput,
  SessionState,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  signerTone,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS, type RecipientType } from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import { Confirmation } from './confirm';
import type { Workspace, WorkspaceRecipient } from './workspace';

/** Paso 2 — Destinatarios (FR-03-010..015, BR-03-05/06). */
@Component({
  selector: 'st-recipients-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, IconComponent, TranslatePipe],
  template: `
    <section class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <label class="flex items-center gap-2 text-label">
          <input
            type="checkbox"
            class="size-5 accent-brand focus-ring"
            [checked]="envelope().routingEnabled"
            (change)="toggleRouting($event)"
          />
          {{ 'action.setRoutingOrder' | t }}
        </label>
        <button stButton variant="secondary" type="button" [disabled]="full()" (click)="addSelf()">
          {{ 'action.addMyself' | t }}
        </button>
      </div>
      <p class="text-body-sm text-ink-muted">
        {{ (envelope().routingEnabled ? 'recipients.routingHelp' : 'recipients.routingOff') | t }}
      </p>

      <!--
        An editable table: each cell is its own control and saves on change, like the cards did.
        The last row adds a recipient. Narrow screens scroll it sideways.
      -->
      <div class="overflow-x-auto rounded-lg border border-line">
        <table class="w-full min-w-[56rem] border-collapse text-body-sm" data-recipients-table>
          <thead class="bg-surface-raised text-left text-label text-ink-muted">
            <tr>
              <th
                scope="col"
                class="px-3 py-2 font-medium"
                [class]="envelope().routingEnabled ? 'w-28' : 'w-16'"
              >
                {{ (envelope().routingEnabled ? 'recipients.order' : 'recipients.number') | t }}
              </th>
              <th scope="col" class="w-32 px-1 py-2 font-medium">{{ 'recipients.type' | t }}</th>
              <th scope="col" class="px-1 py-2 font-medium">{{ 'recipients.name' | t }}</th>
              <th scope="col" class="px-1 py-2 font-medium">{{ 'recipients.email' | t }}</th>
              <th scope="col" class="w-44 px-1 py-2 font-medium">
                {{ 'recipients.verification' | t }}
              </th>
              <th scope="col" class="w-36 px-1 py-2 font-medium">{{ 'recipients.phone' | t }}</th>
              <th scope="col" class="w-12 px-1 py-2">
                <span class="sr-only">{{ 'recipients.actions' | t }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            @if (envelope().recipients.length === 0) {
              <tr class="border-t border-line">
                <td colspan="7" class="px-3 py-4 text-ink-muted">{{ 'recipients.empty' | t }}</td>
              </tr>
            }
            @for (r of sorted(); track r.id) {
              <tr class="border-t border-line align-middle" [attr.data-recipient]="r.id">
                <td class="px-3 py-1">
                  <span class="flex items-center gap-2">
                    @if (r.type === 'signer') {
                      <!-- The signer's colour and number, as in Campos. -->
                      <span
                        class="inline-flex size-6 shrink-0 items-center justify-center rounded-pill text-caption"
                        [class]="tone(r).badge"
                        aria-hidden="true"
                        >{{ signerNumber(r) }}</span
                      >
                    } @else {
                      <span class="inline-block size-6 shrink-0" aria-hidden="true"></span>
                    }
                    @if (envelope().routingEnabled) {
                      <input
                        [class]="orderCell"
                        type="number"
                        min="1"
                        [max]="maxRecipients"
                        [value]="r.routingOrder"
                        [attr.aria-label]="label('recipients.order', r)"
                        (change)="patch(r, { routingOrder: +$any($event.target).value })"
                      />
                    }
                  </span>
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
                  <input
                    [class]="cell"
                    [value]="r.name"
                    [attr.aria-label]="label('recipients.name', r)"
                    (change)="patch(r, { name: $any($event.target).value })"
                  />
                </td>
                <td class="px-1 py-1">
                  <input
                    [class]="cell"
                    type="email"
                    [value]="r.email"
                    [attr.aria-label]="label('recipients.email', r)"
                    (change)="patch(r, { email: $any($event.target).value })"
                  />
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
                      <!-- FR-07-041: SMS only when the server can send it. -->
                      @if (smsAvailable() || r.verificationMethod === 'sms') {
                        <option value="sms">{{ 'recipients.verification.sms' | t }}</option>
                      }
                    </select>
                  } @else {
                    <!-- FR-03-015: Copia recipients do not sign, so they verify nothing. -->
                    <span class="px-2 text-ink-muted">{{ 'recipients.noVerification' | t }}</span>
                  }
                </td>
                <td class="px-1 py-1">
                  <input
                    [class]="cell"
                    type="tel"
                    [value]="r.phone ?? ''"
                    [attr.aria-label]="label('recipients.phone', r)"
                    [attr.aria-describedby]="
                      r.verificationMethod === 'sms' ? 'st-phone-hint' : null
                    "
                    (change)="patch(r, { phone: $any($event.target).value })"
                  />
                </td>
                <td class="px-1 py-1 text-right">
                  <button
                    type="button"
                    class="inline-grid size-10 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-danger focus-ring"
                    [attr.aria-label]="'recipients.removeNamed' | t: { nombre: r.name }"
                    [title]="'action.remove' | t"
                    (click)="askRemove(r)"
                  >
                    <st-icon name="trash" [size]="18" />
                  </button>
                </td>
              </tr>
            }
          </tbody>
          <!-- The add row: its controls belong to the form below the table (form="…"). -->
          <tfoot>
            <tr class="border-t border-dashed border-line-control bg-surface-raised/50">
              <td class="px-3 py-1">
                <span class="flex items-center gap-2 text-ink-muted">
                  <st-icon name="plus" [size]="18" />
                </span>
              </td>
              <td class="px-1 py-1">
                <select
                  [class]="addCell"
                  name="type"
                  form="st-add-recipient"
                  [attr.aria-label]="'recipients.new.type' | t"
                  [value]="draftType()"
                  (change)="draftType.set($any($event.target).value)"
                >
                  <option value="signer">{{ 'recipient.type.signer' | t }}</option>
                  <option value="cc">{{ 'recipient.type.cc' | t }}</option>
                </select>
              </td>
              <td class="px-1 py-1">
                <input
                  [class]="addCell"
                  #newName
                  name="name"
                  form="st-add-recipient"
                  required
                  list="st-recipient-names"
                  autocomplete="off"
                  [placeholder]="'recipients.name' | t"
                  [attr.aria-label]="'recipients.new.name' | t"
                  [value]="draftName()"
                  (input)="onNameInput($event)"
                />
              </td>
              <td class="px-1 py-1">
                <input
                  [class]="addCell"
                  name="email"
                  type="email"
                  form="st-add-recipient"
                  required
                  list="st-recipient-emails"
                  autocomplete="off"
                  [placeholder]="'recipients.email' | t"
                  [attr.aria-label]="'recipients.new.email' | t"
                  [value]="draftEmail()"
                  (input)="onEmailInput($event)"
                />
              </td>
              <td class="px-1 py-1"></td>
              <td class="px-1 py-1">
                <input
                  [class]="addCell"
                  name="phone"
                  type="tel"
                  form="st-add-recipient"
                  [placeholder]="'recipients.phoneShort' | t"
                  [attr.aria-label]="'recipients.new.phone' | t"
                />
              </td>
              <td class="px-1 py-1 text-right">
                <button
                  type="submit"
                  form="st-add-recipient"
                  class="inline-grid size-10 place-items-center rounded-sm bg-brand text-on-brand hover:bg-brand-hover focus-ring disabled:opacity-50"
                  [attr.aria-label]="'action.addRecipient' | t"
                  [title]="'action.addRecipient' | t"
                  [disabled]="full() || adding()"
                  data-add-recipient
                >
                  <st-icon name="plus" [size]="18" />
                </button>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <form id="st-add-recipient" class="hidden" (submit)="add($event)"></form>
      <datalist id="st-recipient-names">
        @for (s of suggestions(); track s.email) {
          <option [value]="s.name">{{ s.email }}</option>
        }
      </datalist>
      <datalist id="st-recipient-emails">
        @for (s of suggestions(); track s.email) {
          <option [value]="s.email">{{ s.name }}</option>
        }
      </datalist>

      @if (anySms()) {
        <p id="st-phone-hint" class="text-caption text-ink-muted">
          {{ 'recipients.phoneHint' | t }}
        </p>
      }
      @if (error()) {
        <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
      }
    </section>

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
export class RecipientsStep {
  readonly envelope = input.required<Workspace>();

  protected readonly maxRecipients = LIMITS.maxRecipientsPerEnvelope;
  /** A table cell's control: borderless until hovered or focused, 40 px tall. */
  protected readonly cell =
    'h-10 w-full min-w-0 rounded-sm border border-transparent bg-transparent px-2 text-body-sm text-ink placeholder:text-ink-muted hover:border-line-control focus:border-line-control focus:bg-surface focus-ring';
  /** The add row's controls show their border, so the row reads as a form. */
  protected readonly addCell =
    'h-10 w-full min-w-0 rounded-sm border border-line-control bg-surface px-2 text-body-sm text-ink placeholder:text-ink-muted focus-ring';
  protected readonly orderCell =
    'h-10 w-14 rounded-sm border border-transparent bg-transparent px-2 text-body-sm text-ink tabular-nums hover:border-line-control focus:border-line-control focus:bg-surface focus-ring';
  protected readonly error = signal<string | null>(null);
  protected readonly adding = signal(false);
  protected readonly draftType = signal<RecipientType>('signer');
  protected readonly draftName = signal('');
  protected readonly draftEmail = signal('');
  protected readonly confirmation = new Confirmation();
  private readonly newName = viewChild<ElementRef<HTMLInputElement>>('newName');

  /** FR-07-041 / AC-07-13: the SMS option shows only when an SMS provider is configured. */
  protected readonly smsAvailable = computed(() => !!this.session.member()?.smsAvailable);

  private readonly session = inject(SessionState);
  private readonly commands = inject(EnvelopeCommands);
  private readonly queries = inject(EnvelopeWorkspaceQueries);

  protected readonly full = computed(
    () => this.envelope().recipients.length >= LIMITS.maxRecipientsPerEnvelope,
  );
  protected readonly sorted = computed(() =>
    [...this.envelope().recipients].sort((a, b) =>
      this.envelope().routingEnabled ? a.routingOrder - b.routingOrder : 0,
    ),
  );

  /** FR-03-012: autocomplete from people the organization sent to before. */
  private readonly suggestionsQuery = injectQuery(() =>
    this.queries.recipientSuggestions(this.draftEmail() || this.draftName()),
  );
  protected readonly suggestions = computed(
    () => this.suggestionsQuery.data()?.recipientSuggestions ?? [],
  );

  /** Signers are numbered in signing order, as in Campos; Copia rows have no number. */
  private readonly signerNumbers = computed(
    () =>
      new Map(
        [...this.envelope().recipients]
          .filter((r) => r.type === 'signer')
          .sort((a, b) => a.routingOrder - b.routingOrder)
          .map((r, i) => [r.id, i + 1]),
      ),
  );
  protected readonly anySms = computed(() =>
    this.envelope().recipients.some((r) => r.type === 'signer' && r.verificationMethod === 'sms'),
  );

  protected tone(r: WorkspaceRecipient) {
    return signerTone(r.colour);
  }

  protected signerNumber(r: WorkspaceRecipient): number {
    return this.signerNumbers().get(r.id) ?? 0;
  }

  /** Each cell's accessible name: the column, then whose row it is. */
  protected label(column: MessageKey, r: WorkspaceRecipient): string {
    return `${translate(column)}, ${r.name}`;
  }

  protected onNameInput(event: Event): void {
    const name = (event.target as HTMLInputElement).value;
    this.draftName.set(name);
    const match = this.suggestions().find((s) => s.name === name);
    if (match && !this.draftEmail()) this.draftEmail.set(match.email);
  }

  protected onEmailInput(event: Event): void {
    const email = (event.target as HTMLInputElement).value;
    this.draftEmail.set(email);
    const match = this.suggestions().find((s) => s.email === email);
    if (match && !this.draftName()) this.draftName.set(match.name);
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const input: RecipientInput = {
      type: this.draftType(),
      name: String(data.get('name') ?? ''),
      email: String(data.get('email') ?? ''),
      phone: String(data.get('phone') ?? '') || null,
    };
    this.adding.set(true);
    const ok = await this.withConfirm(input.email, (confirmSignerAndCopy) =>
      this.commands.addRecipient(this.envelope().id, { ...input, confirmSignerAndCopy }),
    );
    this.adding.set(false);
    // The new row appears during the refetch; don't wipe a next entry typed meanwhile.
    const after = new FormData(form);
    const untouched = (['name', 'email', 'phone'] as const).every(
      (k) => String(after.get(k) ?? '') === String(data.get(k) ?? ''),
    );
    if (ok && untouched) {
      form.reset();
      this.draftName.set('');
      this.draftEmail.set('');
      // Ready for the next person.
      this.newName()?.nativeElement.focus();
    }
  }

  protected addSelf(): Promise<boolean> {
    return this.attempt(() => this.commands.addSelfAsSigner(this.envelope().id));
  }

  protected async patch(r: WorkspaceRecipient, change: RecipientPatchInput): Promise<void> {
    await this.withConfirm(change.email ?? r.email, (confirmSignerAndCopy) =>
      this.commands.updateRecipient(this.envelope().id, r.id, { ...change, confirmSignerAndCopy }),
    );
  }

  protected toggleRouting(event: Event): Promise<boolean> {
    const enabled = (event.target as HTMLInputElement).checked;
    return this.attempt(() => this.commands.setRoutingEnabled(this.envelope().id, enabled));
  }

  protected askRemove(r: WorkspaceRecipient): void {
    this.confirmation.ask(
      translate('recipients.removeConfirm', { nombre: r.name }),
      translate('action.remove'),
      async () =>
        void (await this.attempt(() => this.commands.removeRecipient(this.envelope().id, r.id))),
    );
  }

  /** BR-03-05: the same person as Firmante and Copia needs the sender's confirmation. */
  private async withConfirm(
    email: string,
    action: (confirmSignerAndCopy: boolean) => Promise<unknown>,
  ): Promise<boolean> {
    try {
      await action(false);
      this.error.set(null);
      return true;
    } catch (error) {
      if (errorReason(error) !== 'confirmSignerAndCopy') return this.fail(error);
      this.confirmation.ask(
        translate('error.confirmSignerAndCopy', { email }),
        translate('action.addRecipient'),
        async () => void (await this.attempt(() => action(true))),
      );
      return false;
    }
  }

  private async attempt(action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      this.error.set(null);
      return true;
    } catch (error) {
      return this.fail(error);
    }
  }

  private fail(error: unknown): false {
    const m = describeError(error);
    this.error.set(translate(m.key, m.params));
    return false;
  }
}
