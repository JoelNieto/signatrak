import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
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
  InputDirective,
  signerTone,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS, type RecipientType } from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import { Confirmation } from './confirm';
import type { Workspace, WorkspaceRecipient } from './workspace';

/** Paso 2 — Destinatarios (FR-03-010..015, BR-03-05/06). */
@Component({
  selector: 'st-recipients-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, InputDirective, TranslatePipe],
  template: `
    <section class="flex flex-col gap-6">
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

      @if (envelope().recipients.length === 0) {
        <p class="text-ink-muted">{{ 'recipients.empty' | t }}</p>
      }

      <ul class="flex flex-col gap-3">
        @for (r of sorted(); track r.id; let i = $index) {
          <li class="grid gap-3 rounded-lg border border-line p-4 md:grid-cols-12 md:items-end">
            @if (envelope().routingEnabled) {
              <label class="flex flex-col gap-1 md:col-span-1">
                <span class="text-label">{{ 'recipients.order' | t }}</span>
                <input
                  stInput
                  type="number"
                  min="1"
                  [max]="maxRecipients"
                  [value]="r.routingOrder"
                  (change)="patch(r, { routingOrder: +$any($event.target).value })"
                />
              </label>
            }
            <label class="flex flex-col gap-1 md:col-span-2">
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
            <label class="flex flex-col gap-1 md:col-span-3">
              <span class="flex items-center gap-2 text-label">
                @if (r.type === 'signer') {
                  <span
                    class="inline-flex size-5 items-center justify-center rounded-pill text-caption"
                    [class]="tone(r).badge"
                    aria-hidden="true"
                    >{{ i + 1 }}</span
                  >
                }
                {{ 'recipients.name' | t }}
              </span>
              <input
                stInput
                [value]="r.name"
                (change)="patch(r, { name: $any($event.target).value })"
              />
            </label>
            <label class="flex flex-col gap-1 md:col-span-3">
              <span class="text-label">{{ 'recipients.email' | t }}</span>
              <input
                stInput
                type="email"
                [value]="r.email"
                (change)="patch(r, { email: $any($event.target).value })"
              />
            </label>
            @if (r.type === 'signer') {
              <label class="flex flex-col gap-1 md:col-span-2">
                <span class="text-label">{{ 'recipients.verification' | t }}</span>
                <select
                  stInput
                  [value]="r.verificationMethod"
                  (change)="patch(r, { verificationMethod: $any($event.target).value })"
                >
                  <option value="email">{{ 'recipients.verification.email' | t }}</option>
                  <!-- FR-07-041: SMS only when the server can send it. -->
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
            @if (r.type === 'signer' && r.verificationMethod === 'sms') {
              <label class="flex flex-col gap-1 md:col-span-4">
                <span class="text-label">{{ 'recipients.phone' | t }}</span>
                <input
                  stInput
                  type="tel"
                  [value]="r.phone ?? ''"
                  (change)="patch(r, { phone: $any($event.target).value })"
                />
                <span class="text-caption text-ink-muted">{{ 'recipients.phoneHint' | t }}</span>
              </label>
            }
          </li>
        }
      </ul>

      <form
        class="grid gap-3 rounded-lg border border-dashed border-line-control p-4 md:grid-cols-12 md:items-end"
        (submit)="add($event)"
      >
        <label class="flex flex-col gap-1 md:col-span-2">
          <span class="text-label">{{ 'recipients.type' | t }}</span>
          <select
            stInput
            name="type"
            [value]="draftType()"
            (change)="draftType.set($any($event.target).value)"
          >
            <option value="signer">{{ 'recipient.type.signer' | t }}</option>
            <option value="cc">{{ 'recipient.type.cc' | t }}</option>
          </select>
        </label>
        <label class="flex flex-col gap-1 md:col-span-3">
          <span class="text-label">{{ 'recipients.name' | t }}</span>
          <input
            stInput
            name="name"
            required
            list="st-recipient-names"
            autocomplete="off"
            [value]="draftName()"
            (input)="onNameInput($event)"
          />
        </label>
        <label class="flex flex-col gap-1 md:col-span-3">
          <span class="text-label">{{ 'recipients.email' | t }}</span>
          <input
            stInput
            name="email"
            type="email"
            required
            list="st-recipient-emails"
            autocomplete="off"
            [value]="draftEmail()"
            (input)="onEmailInput($event)"
          />
        </label>
        <label class="flex flex-col gap-1 md:col-span-2">
          <span class="text-label">{{ 'recipients.phone' | t }}</span>
          <input stInput name="phone" type="tel" />
        </label>
        <div class="md:col-span-2">
          <button
            stButton
            variant="secondary"
            type="submit"
            class="w-full"
            [disabled]="full()"
            [loading]="adding()"
          >
            {{ 'action.addRecipient' | t }}
          </button>
        </div>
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
      </form>

      @if (error()) {
        <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
      }
    </section>

    <st-dialog
      [open]="!!confirmation.pending()"
      [heading]="'recipients.type' | t"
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
  protected readonly error = signal<string | null>(null);
  protected readonly adding = signal(false);
  protected readonly draftType = signal<RecipientType>('signer');
  protected readonly draftName = signal('');
  protected readonly draftEmail = signal('');
  protected readonly confirmation = new Confirmation();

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

  protected tone(r: WorkspaceRecipient) {
    return signerTone(r.colour);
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
