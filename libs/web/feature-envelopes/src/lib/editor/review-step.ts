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
import {
  ButtonDirective,
  IconComponent,
  InputDirective,
  signerTone,
  TranslatePipe,
} from '@signatrak/web/ui';
import { formatSenderValue, LIMITS, type SenderFieldType } from '@signatrak/shared/domain';
import { translate, type MessageKey, type MessageParams } from '@signatrak/shared/i18n';
import type { Step, Workspace } from './workspace';
import { flattenPages } from './page-navigation';
import { PageNavigator } from './page-navigator';
import { SENDER } from './field-editor-state';
import { pageList, senderKeysInOrder } from './sender-value';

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
  // FR-05-060: sender values are filled in Datos del sobre.
  senderFieldMissing: 'datos',
  senderValueDoesNotFit: 'datos',
  senderValueUnprintable: 'datos',
  nameUnprintable: 'destinatarios',
  optionUnprintable: 'campos',
};

/** Where a link from the review goes: a step, and in Campos a page and a signer. */
export interface ReviewLink {
  step: Step;
  documento?: string;
  /** A page number, or "ultima" for the envelope's last page. */
  pagina?: string;
  firmante?: string;
  /** In Datos del sobre, the sender value to focus. */
  dato?: string;
}

/** Paso 4 — Revisar y enviar (FR-03-030..033, FR-03-040..042). */
@Component({
  selector: 'st-review-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, IconComponent, InputDirective, PageNavigator, TranslatePipe],
  template: `
    <!-- FR-03-033: message and settings on the left, the summary and send on the right. -->
    <div class="grid gap-8 lg:grid-cols-3">
      <div class="flex flex-col gap-6 lg:col-span-2">
        <!-- Every page with its fields, in each signer's colour; a page opens in Campos. -->
        @if (pages().length > 0) {
          <section
            class="flex flex-col gap-4 rounded-lg border border-line p-6"
            data-review-preview
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex flex-col gap-1">
                <h2 class="text-heading-md">{{ 'review.preview' | t }}</h2>
                <p class="text-body-sm text-ink-muted">{{ 'review.previewHint' | t }}</p>
              </div>
              <button
                stButton
                variant="secondary"
                size="sm"
                type="button"
                [disabled]="!hasSigners()"
                (click)="previewAs.emit(null)"
                data-preview-as
              >
                <st-icon name="eye" [size]="16" />
                {{ 'preview.openAs' | t }}
              </button>
            </div>
            <st-page-navigator
              layout="grid"
              class="-m-3 max-h-[36rem] overflow-y-auto"
              [pages]="pages()"
              [fields]="pageFields()"
              [colours]="colours()"
              [current]="-1"
              (pick)="openPage($event)"
            />
          </section>
        }
        <!-- FR-05-054: every sender value with its label and pages; edited in Datos del sobre. -->
        @if (senderKeys().length > 0) {
          <section
            class="flex flex-col gap-4 rounded-lg border border-line p-6"
            data-review-sender-values
          >
            <h2 class="text-heading-md">{{ 'templates.senderFields.title' | t }}</h2>
            <div class="overflow-x-auto rounded-lg border border-line">
              <table class="w-full border-collapse text-body-sm">
                <thead class="bg-surface-raised text-left text-label text-ink-muted">
                  <tr>
                    <th scope="col" class="px-3 py-2 font-medium">
                      {{ 'templates.senderFields.column' | t }}
                    </th>
                    <th scope="col" class="px-3 py-2 font-medium">
                      {{ 'fields.sender.value' | t }}
                    </th>
                    <th scope="col" class="px-3 py-2 font-medium">{{ 'fields.pages' | t }}</th>
                    <th scope="col" class="w-12 px-1 py-2">
                      <span class="sr-only">{{ 'recipients.actions' | t }}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (k of senderKeys(); track k.key) {
                    <tr class="border-t border-line" [attr.data-review-value]="k.key">
                      <th scope="row" class="px-3 py-2 text-left font-medium text-ink">
                        {{ k.label }}
                      </th>
                      <td class="px-3 py-2 break-words whitespace-pre-line text-ink">
                        {{ shown(k) }}
                      </td>
                      <td class="px-3 py-2 text-ink-muted tabular-nums">
                        {{ pageList(k.pages) }}
                      </td>
                      <td class="px-1 py-1 text-right">
                        <button
                          type="button"
                          class="inline-grid size-10 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-ink focus-ring"
                          [attr.aria-label]="('action.edit' | t) + ': ' + k.label"
                          [title]="'action.edit' | t"
                          [attr.data-edit-value]="k.key"
                          (click)="goTo.emit({ step: 'datos', dato: k.key })"
                        >
                          <st-icon name="pen" [size]="16" />
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        <section class="flex flex-col gap-4 rounded-lg border border-line p-6">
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

        <section class="flex flex-col gap-4 rounded-lg border border-line p-6">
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

      <aside class="flex flex-col gap-4 self-start lg:sticky lg:top-4">
        @if (envelope().sendIssues.length === 0) {
          <p
            class="flex items-center gap-2 rounded-lg bg-success-subtle p-5 text-label text-success"
          >
            <st-icon name="check" />
            {{ 'review.ready' | t }}
          </p>
        } @else {
          <section class="flex flex-col gap-3 rounded-lg bg-danger-subtle p-5" role="alert">
            <h2 class="flex items-center gap-2 text-label text-danger">
              <st-icon name="alert" />
              {{ 'review.issues' | t }}
            </h2>
            <ul class="flex flex-col gap-2 text-body-sm" role="list">
              @for (issue of envelope().sendIssues; track $index) {
                <li class="flex items-start justify-between gap-2">
                  <span class="text-ink">{{ issueText(issue) }}</span>
                  @if (issueStep(issue.code); as step) {
                    <button
                      stButton
                      variant="quiet"
                      size="sm"
                      type="button"
                      (click)="fix(issue, step)"
                    >
                      {{ 'review.fix' | t }}
                    </button>
                  }
                </li>
              }
            </ul>
          </section>
        }

        <section class="flex flex-col gap-4 rounded-lg border border-line p-5">
          <div class="flex flex-col gap-2">
            <h2 class="text-label text-ink-muted">{{ 'review.documents' | t }}</h2>
            <ol class="flex flex-col gap-1 text-body-sm">
              @for (d of envelope().documents; track d.id) {
                <li>
                  {{ d.name }} ·
                  <span class="text-ink-muted">{{
                    (d.pageCount === 1 ? 'documents.pagesOne' : 'documents.pages')
                      | t: { n: d.pageCount ?? 0 }
                  }}</span>
                </li>
              }
            </ol>
          </div>
          <div class="flex flex-col gap-2 border-t border-line pt-4">
            <h2 class="text-label text-ink-muted">{{ 'review.recipients' | t }}</h2>
            <ol class="flex flex-col gap-2 text-body-sm">
              @for (r of recipients(); track r.id) {
                <li class="flex items-center justify-between gap-2">
                  <span class="flex min-w-0 items-center gap-2">
                    @if (envelope().routingEnabled) {
                      <span class="text-caption text-ink-muted">{{ r.routingOrder }}</span>
                    }
                    @if (r.type === 'signer') {
                      <span
                        class="size-3 shrink-0 rounded-pill"
                        [class]="tone(r.colour).badge"
                        aria-hidden="true"
                      ></span>
                    }
                    <span class="truncate font-medium">{{ r.name }}</span>
                  </span>
                  @if (r.type === 'signer') {
                    <!-- The count opens the preview through this signer's eyes. -->
                    <button
                      type="button"
                      class="inline-flex shrink-0 items-center gap-1 rounded-sm underline-offset-4 focus-ring hover:underline"
                      [class]="fieldCount(r.id) === 0 ? 'text-danger' : 'text-brand'"
                      [title]="'preview.asNamed' | t: { nombre: r.name }"
                      [attr.aria-label]="
                        ('review.fieldsPerSigner' | t: { n: fieldCount(r.id) }) +
                        ' · ' +
                        ('preview.asNamed' | t: { nombre: r.name })
                      "
                      (click)="previewAs.emit(r.id)"
                      [attr.data-preview-signer]="r.id"
                    >
                      <st-icon name="eye" [size]="14" />
                      {{ 'review.fieldsPerSigner' | t: { n: fieldCount(r.id) } }}
                    </button>
                  } @else {
                    <span class="shrink-0 text-ink-muted">{{ typeLabel(r.type) }}</span>
                  }
                </li>
              }
            </ol>
          </div>
        </section>

        <button
          stButton
          size="lg"
          type="button"
          class="w-full"
          [disabled]="envelope().sendIssues.length > 0"
          [loading]="sending()"
          (click)="send()"
        >
          <st-icon name="send" />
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
  readonly goTo = output<ReviewLink>();
  /** Opens the signer preview, for one signer or the first. */
  readonly previewAs = output<string | null>();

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

  protected readonly pages = computed(() => flattenPages(this.envelope().documents));
  protected readonly hasSigners = computed(() =>
    this.envelope().recipients.some((r) => r.type === 'signer'),
  );
  protected readonly colours = computed(
    () => new Map(this.envelope().recipients.map((r) => [r.id, r.colour] as const)),
  );
  /** FR-05-053: one entry per key, in document order. */
  protected readonly senderKeys = computed(() =>
    senderKeysInOrder(this.envelope().senderFields, this.envelope().documents),
  );
  /** The thumbnails show sender fields too, in their neutral colour. */
  protected readonly pageFields = computed(() => [
    ...this.envelope().fields,
    ...this.envelope().senderFields.map((f) => ({ ...f, recipientId: SENDER })),
  ]);
  protected readonly pageList = pageList;

  /** The value as signers will see it on the page (FR-05-057); empty shows a dash. */
  protected shown(k: { type: string; decimals?: number | null; value?: string | null }): string {
    return k.value
      ? formatSenderValue(
          { type: k.type as SenderFieldType, decimals: k.decimals ?? null },
          k.value,
        )
      : '—';
  }

  /** A thumbnail opens its page in Campos. */
  protected openPage(index: number): void {
    const p = this.pages()[index];
    if (p) this.goTo.emit({ step: 'campos', documento: p.documentId, pagina: String(p.page) });
  }

  /**
   * FR-03-040: each issue links to where it is fixed. A signer without a Firma
   * opens Campos with them selected, on the last page, where a signature usually goes.
   */
  protected fix(issue: Workspace['sendIssues'][number], step: Step): void {
    if (issue.code === 'missingSignature' && issue.recipientId) {
      this.goTo.emit({ step, pagina: 'ultima', firmante: issue.recipientId });
    } else if (ISSUE_STEP[issue.code] === 'datos' && issue.key) {
      // AC-05-14: the link goes to the value itself.
      this.goTo.emit({ step, dato: issue.key });
    } else {
      this.goTo.emit({ step });
    }
  }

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
    for (const k of ['nombre', 'email', 'min', 'max', 'campo', 'caracteres'] as const) {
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
