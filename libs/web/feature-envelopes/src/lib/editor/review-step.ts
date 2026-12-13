import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  describeError,
  EnvelopeCommands,
  type UpdateEnvelopeInput,
} from '@signatrak/web/data-access';
import { ButtonDirective, InputDirective, signerTone, TranslatePipe } from '@signatrak/web/ui';
import { LIMITS } from '@signatrak/shared/domain';
import { translate, type MessageKey, type MessageParams } from '@signatrak/shared/i18n';
import type { Step, Workspace } from './workspace';

/** Which step fixes each send issue (FR-03-040: "links to fix them"). */
const ISSUE_STEP: Record<string, Step> = {
  noDocuments: 'documentos',
  tooManyDocuments: 'documentos',
  documentsProcessing: 'documentos',
  noSigners: 'destinatarios',
  tooManyRecipients: 'destinatarios',
  invalidEmail: 'destinatarios',
  duplicateSigner: 'destinatarios',
  missingSignature: 'campos',
  invalidExpiry: 'revisar',
  messageTooLong: 'revisar',
};

/** Paso 4 — Revisar y enviar (FR-03-030..033, FR-03-040..042). */
@Component({
  selector: 'st-review-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  template: `
    <div class="grid gap-8 lg:grid-cols-3">
      <div class="flex flex-col gap-8 lg:col-span-2">
        <section class="flex flex-col gap-3">
          <h2 class="text-heading-md">{{ 'review.documents' | t }}</h2>
          <ol class="flex flex-col gap-1 text-body-sm">
            @for (d of envelope().documents; track d.id) {
              <li>
                {{ d.order }}. {{ d.name }} ·
                <span class="text-ink-muted">{{
                  'documents.pages' | t: { n: d.pageCount ?? 0 }
                }}</span>
              </li>
            }
          </ol>
        </section>

        <section class="flex flex-col gap-3">
          <h2 class="text-heading-md">{{ 'review.recipients' | t }}</h2>
          <ol class="flex flex-col gap-2 text-body-sm">
            @for (r of recipients(); track r.id) {
              <li class="flex flex-wrap items-center gap-2">
                @if (envelope().routingEnabled) {
                  <span class="text-caption text-ink-muted">{{
                    'detail.order' | t: { n: r.routingOrder }
                  }}</span>
                }
                @if (r.type === 'signer') {
                  <span
                    class="size-3 rounded-pill"
                    [class]="tone(r.colour).badge"
                    aria-hidden="true"
                  ></span>
                }
                <span class="font-medium">{{ r.name }}</span>
                <span class="text-ink-muted">{{ r.email }}</span>
                <span class="text-ink-muted"
                  >·
                  {{ typeLabel(r.type) }}
                  @if (r.type === 'signer') {
                    · {{ 'review.fieldsPerSigner' | t: { n: fieldCount(r.id) } }}
                  }
                </span>
              </li>
            }
          </ol>
        </section>

        <section class="flex flex-col gap-4">
          <h2 class="text-heading-md">{{ 'review.message' | t }}</h2>
          <label class="flex flex-col gap-1">
            <span class="text-label">{{ 'review.subject' | t }}</span>
            <input
              stInput
              maxlength="200"
              [value]="envelope().subject ?? ''"
              [placeholder]="defaultSubject()"
              (change)="save({ subject: $any($event.target).value })"
            />
          </label>
          <label class="flex flex-col gap-1">
            <span class="text-label">{{ 'review.messageLabel' | t }}</span>
            <textarea
              stInput
              rows="4"
              [attr.maxlength]="maxMessage"
              [value]="envelope().message ?? ''"
              (input)="messageLength.set($any($event.target).value.length)"
              (change)="save({ message: $any($event.target).value })"
            ></textarea>
            <span class="self-end text-caption text-ink-muted">
              {{
                'review.characters'
                  | t: { n: messageLength() ?? envelope().message?.length ?? 0, max: maxMessage }
              }}
            </span>
          </label>
        </section>

        <section class="flex flex-col gap-4">
          <h2 class="text-heading-md">{{ 'review.settings' | t }}</h2>
          <label class="flex max-w-xs flex-col gap-1">
            <span class="text-label">{{ 'review.expiryDays' | t }}</span>
            <input
              stInput
              type="number"
              [min]="limits.minExpiryDays"
              [max]="limits.maxExpiryDays"
              [value]="envelope().expiryDays"
              (change)="save({ expiryDays: +$any($event.target).value })"
            />
          </label>
          <label class="flex items-center gap-2 text-label">
            <input
              type="checkbox"
              class="size-5 accent-brand"
              [checked]="envelope().reminderEnabled"
              (change)="save({ reminderEnabled: $any($event.target).checked })"
            />
            {{ 'review.reminders' | t }}
          </label>
          @if (envelope().reminderEnabled) {
            <label class="flex max-w-xs flex-col gap-1">
              <span class="text-label">{{ 'review.reminderInterval' | t }}</span>
              <input
                stInput
                type="number"
                [min]="limits.minReminderIntervalDays"
                [max]="limits.maxReminderIntervalDays"
                [value]="envelope().reminderIntervalDays"
                (change)="save({ reminderIntervalDays: +$any($event.target).value })"
              />
            </label>
          }
        </section>
      </div>

      <aside
        class="flex flex-col gap-4 self-start rounded-lg border border-line p-6 lg:sticky lg:top-4"
      >
        <h2 class="text-heading-md">{{ 'review.issues' | t }}</h2>
        @if (envelope().sendIssues.length === 0) {
          <p class="text-success">{{ 'review.ready' | t }}</p>
        } @else {
          <ul class="flex flex-col gap-2 text-body-sm" role="list">
            @for (issue of envelope().sendIssues; track $index) {
              <li class="flex items-start justify-between gap-2">
                <span class="text-danger">{{ issueText(issue) }}</span>
                @if (issueStep(issue.code); as step) {
                  <button
                    stButton
                    variant="quiet"
                    size="sm"
                    type="button"
                    (click)="goTo.emit(step)"
                  >
                    {{ 'review.fix' | t }}
                  </button>
                }
              </li>
            }
          </ul>
        }
        <button
          stButton
          size="lg"
          type="button"
          [disabled]="envelope().sendIssues.length > 0"
          [loading]="sending()"
          (click)="send()"
        >
          {{ 'action.sendEnvelope' | t }}
        </button>
        @if (error()) {
          <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
        }
      </aside>
    </div>
  `,
})
export class ReviewStep {
  readonly envelope = input.required<Workspace>();
  readonly goTo = output<Step>();

  protected readonly limits = LIMITS;
  protected readonly maxMessage = LIMITS.maxMessageLength;
  protected readonly messageLength = signal<number | null>(null);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly commands = inject(EnvelopeCommands);
  private readonly router = inject(Router);
  /** FR-03-042: one key per send attempt, reused if the same attempt is retried. */
  private idempotencyKey = crypto.randomUUID();

  protected readonly recipients = computed(() =>
    [...this.envelope().recipients].sort((a, b) =>
      this.envelope().routingEnabled ? a.routingOrder - b.routingOrder : 0,
    ),
  );
  protected readonly defaultSubject = computed(() =>
    translate('send.defaultSubject', { titulo: this.envelope().title }),
  );

  protected tone(colour: string | null) {
    return signerTone(colour);
  }

  protected typeLabel(type: string): string {
    return translate(`recipient.type.${type}` as MessageKey);
  }

  protected fieldCount(recipientId: string): number {
    return this.envelope().fields.filter((f) => f.recipientId === recipientId).length;
  }

  protected issueStep(code: string): Step | null {
    const step = ISSUE_STEP[code];
    return step && step !== 'revisar' ? step : null;
  }

  protected issueText(issue: Workspace['sendIssues'][number]): string {
    const params: MessageParams = {};
    for (const k of ['nombre', 'email', 'min', 'max'] as const) {
      const v = issue[k];
      if (v !== null && v !== undefined) params[k] = v;
    }
    return translate(`send.${issue.code}` as MessageKey, params);
  }

  protected async save(input: UpdateEnvelopeInput): Promise<void> {
    try {
      await this.commands.update(this.envelope().id, input);
      this.error.set(null);
    } catch (error) {
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
    }
  }

  protected async send(): Promise<void> {
    this.sending.set(true);
    this.error.set(null);
    try {
      const notified = await this.commands.send(this.envelope().id, this.idempotencyKey);
      await this.router.navigate(['/sobres', this.envelope().id], {
        state: { notice: translate('send.success', { n: notified }) },
      });
    } catch (error) {
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
      // A refused send can be fixed and tried again as a new attempt.
      this.idempotencyKey = crypto.randomUUID();
    } finally {
      this.sending.set(false);
    }
  }
}
