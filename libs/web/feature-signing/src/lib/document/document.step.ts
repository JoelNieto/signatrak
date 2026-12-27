import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  DEFAULT_FIELD_STYLE,
  fieldColourCss,
  isValidDeclineReason,
  LIMITS,
  type FieldStyle,
} from '@signatrak/shared/domain';
import {
  ButtonDirective,
  DialogComponent,
  FieldText,
  InputDirective,
  TranslatePipe,
} from '@signatrak/web/ui';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import {
  SigningApi,
  SigningApiError,
  type AdoptedSignature,
  type CompletedField,
  type FieldChange,
  type FinishResult,
  type SenderValue,
  type SignatureKind,
  type SignerEnvelope,
  type SignerField,
} from '../signing-api';
import { errorMessage, type Message } from '../signing-messages';
import { AdoptSignatureDialog } from './adopt-signature.dialog';

type Dialog =
  | { kind: 'adopt'; signature: SignatureKind; fieldId: string }
  | { kind: 'text'; field: SignerField }
  | { kind: 'choice'; field: SignerField }
  | { kind: 'clear'; field: SignerField }
  | { kind: 'decline' }
  | null;

const ZOOMS = [1, 1.5, 2] as const;

const TYPE_LABEL: Record<SignerField['type'], MessageKey> = {
  signature: 'field.type.signature',
  initials: 'field.type.initials',
  name: 'field.type.name',
  date_signed: 'field.type.date_signed',
  text: 'field.type.text',
  checkbox: 'field.type.checkbox',
  dropdown: 'field.type.dropdown',
};

/**
 * Documento (FR-04-021..024, FR-04-030..036, FR-04-040, FR-04-043): the
 * sender's message, every page at screen width with zoom, the signer's own
 * fields on top, and a guide with "Siguiente" and "Finalizar firma". Each
 * change is saved as it happens (FR-04-035); the server's progress is the
 * source of truth for what is left.
 */
@Component({
  selector: 'st-document-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AdoptSignatureDialog,
    ButtonDirective,
    DialogComponent,
    FieldText,
    InputDirective,
    TranslatePipe,
  ],
  host: { class: 'block' },
  template: `
    @let env = envelope();
    <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <h1 class="min-w-0 text-heading-lg text-balance outline-none" tabindex="-1" data-step-heading>
        {{ env.title }}
      </h1>
      <!-- A way out, not a competing action: a text button aligned with the title. -->
      <button
        type="button"
        class="inline-flex min-h-11 items-center rounded-sm text-body text-brand underline-offset-4 hover:underline focus-ring"
        (click)="openDecline()"
      >
        {{ 'sign.decline' | t }}
      </button>
    </div>

    @if (env.message) {
      <!-- FR-04-021: the sender's note, set as a quotation from them. -->
      <figure class="mt-5 border-l-2 border-line-control pl-4">
        <figcaption class="text-body-sm text-ink-muted">{{ messageLabel() }}</figcaption>
        <blockquote class="mt-1 whitespace-pre-line text-body">{{ env.message }}</blockquote>
      </figure>
    }

    <!-- The documents sit on the sunken surface, like paper on a desk (design tokens). -->
    <div class="-mx-4 mt-6 bg-surface-sunken sm:mx-0 sm:rounded-lg">
      <div class="flex items-center justify-end gap-2 px-4 pt-3 sm:px-6">
        <span class="text-caption text-ink-muted" aria-live="polite">
          {{ 'sign.zoom' | t: { n: zoom() * 100 } }}
        </span>
        <button
          stButton
          variant="secondary"
          type="button"
          class="min-w-11"
          [attr.aria-label]="'sign.zoomOut' | t"
          [disabled]="zoom() === zooms[0]"
          (click)="zoomBy(-1)"
        >
          −
        </button>
        <button
          stButton
          variant="secondary"
          type="button"
          class="min-w-11"
          [attr.aria-label]="'sign.zoomIn' | t"
          [disabled]="zoom() === zooms[zooms.length - 1]"
          (click)="zoomBy(1)"
        >
          +
        </button>
      </div>

      <div class="overflow-x-auto">
        <div class="flex flex-col gap-8 px-4 pt-3 pb-8 sm:px-6" [style.width.%]="zoom() * 100">
          @for (doc of env.documents; track doc.id) {
            <section class="flex flex-col gap-3" [attr.aria-label]="doc.name">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-label">{{ doc.name }}</h2>
                <a
                  class="inline-flex min-h-11 items-center rounded-sm text-body-sm text-brand underline focus-ring"
                  target="_blank"
                  rel="noopener"
                  [href]="api.originalUrl(doc.id)"
                  [attr.aria-label]="'sign.downloadOriginalOf' | t: { nombre: doc.name }"
                  >{{ 'sign.downloadOriginal' | t }}</a
                >
              </div>
              @for (page of doc.pages; track $index; let n = $index) {
                <div
                  class="@container relative w-full border border-line bg-surface"
                  data-paper
                  [style.aspect-ratio]="page.width + ' / ' + page.height"
                >
                  <img
                    class="absolute inset-0 size-full select-none"
                    loading="lazy"
                    draggable="false"
                    [src]="api.pageUrl(doc.id, n + 1)"
                    [alt]="
                      'sign.page' | t: { documento: doc.name, n: n + 1, total: doc.pages.length }
                    "
                  />
                  <!--
                    FR-05-056: what the sender filled, printed on the page like the sealed PDF
                    will show it. Not a field: it cannot be selected and does not count.
                  -->
                  @for (v of senderValuesOn(doc.id, n + 1); track $index) {
                    <span
                      class="pointer-events-none absolute flex overflow-hidden border-l-2 border-ink-muted bg-surface-raised/80"
                      [style]="box(v, page)"
                      [title]="'sign.senderValue' | t: { campo: v.label }"
                      data-sender-value
                      ><span class="sr-only"
                        >{{ 'sign.senderValue' | t: { campo: v.label } }}:</span
                      >
                      <st-field-text
                        [text]="v.text"
                        [fieldStyle]="v.style"
                        [width]="v.width"
                        [height]="v.height"
                        [pageWidth]="page.width"
                        [multiline]="v.multiline"
                      />
                    </span>
                  }
                  <!--
                    FR-04-025, BR-04-14: what signers who already finished completed, as it
                    will print. Not fields: they cannot be selected and do not count.
                  -->
                  @for (c of completedOn(doc.id, n + 1); track $index) {
                    <span
                      class="pointer-events-none absolute flex items-center justify-center overflow-hidden border-l-2 border-ink-muted bg-surface-raised/80 text-ink"
                      [style]="box(c, page)"
                      [title]="'sign.otherSigner' | t: { nombre: c.signerName }"
                      data-completed-field
                      ><span class="sr-only"
                        >{{ 'sign.otherSigner' | t: { nombre: c.signerName } }}:</span
                      >
                      @switch (c.kind) {
                        @case ('image') {
                          <img [src]="c.imageUrl" alt="" class="size-full object-contain" />
                        }
                        @case ('check') {
                          <span class="text-body" [style.color]="tick(c.style)">✓</span>
                        }
                        @default {
                          <st-field-text
                            [text]="c.text ?? ''"
                            [fieldStyle]="c.style"
                            [width]="c.width"
                            [height]="c.height"
                            [pageWidth]="page.width"
                          />
                        }
                      }
                    </span>
                  }
                  @for (f of fieldsOn(doc.id, n + 1); track f.id) {
                    @if (f.type === 'name' || f.type === 'date_signed') {
                      <!-- FR-04-034: filled by the system at signing; shown as a preview. -->
                      <span
                        class="absolute flex items-center overflow-hidden rounded-sm border border-dashed border-line-control bg-surface-sunken/70"
                        [style]="box(f, page)"
                        [attr.aria-label]="fieldLabel(f)"
                      >
                        <st-field-text
                          [text]="f.type === 'name' ? env.preview.name : env.preview.dateSigned"
                          [fieldStyle]="f.style"
                          [width]="f.width"
                          [height]="f.height"
                          [pageWidth]="page.width"
                        />
                      </span>
                    } @else {
                      <button
                        type="button"
                        class="absolute flex items-center justify-center overflow-hidden rounded-sm text-caption focus-ring before:absolute before:-inset-2 before:content-['']"
                        [class]="fieldClass(f)"
                        [style]="box(f, page)"
                        [id]="'field-' + f.id"
                        [attr.aria-label]="fieldLabel(f)"
                        [attr.aria-pressed]="f.type === 'checkbox' ? f.value === 'true' : null"
                        [attr.aria-busy]="busyField() === f.id"
                        (click)="activate(f)"
                      >
                        @switch (f.type) {
                          @case ('checkbox') {
                            <span
                              aria-hidden="true"
                              class="text-body"
                              [style.color]="tick(f.style)"
                              >{{ f.value === 'true' ? '✓' : '' }}</span
                            >
                          }
                          @case ('text') {
                            <!-- FR-09-021: the value in its style; the prompt keeps the app's look. -->
                            @if (f.value) {
                              <st-field-text
                                [text]="f.value"
                                [fieldStyle]="f.style"
                                [width]="f.width"
                                [height]="f.height"
                                [pageWidth]="page.width"
                              />
                            } @else {
                              <span class="w-full truncate px-1 text-left text-ink">{{
                                f.placeholder || ('sign.field.write' | t)
                              }}</span>
                            }
                          }
                          @case ('dropdown') {
                            @if (f.value) {
                              <st-field-text
                                [text]="f.value"
                                [fieldStyle]="f.style"
                                [width]="f.width"
                                [height]="f.height"
                                [pageWidth]="page.width"
                              />
                            } @else {
                              <span class="flex w-full items-center gap-1 px-1 text-left text-ink">
                                <span class="min-w-0 flex-1 truncate">{{
                                  'sign.field.choose' | t
                                }}</span>
                                <svg
                                  viewBox="0 0 24 24"
                                  class="size-[1em] shrink-0 fill-none stroke-current stroke-2"
                                  aria-hidden="true"
                                >
                                  <path d="m6 9 6 6 6-6" />
                                </svg>
                              </span>
                            }
                          }
                          @default {
                            @if (f.filled && imageFor(f); as src) {
                              <img [src]="src" alt="" class="size-full object-contain" />
                            } @else if (f.filled) {
                              <span aria-hidden="true" class="text-success">✓</span>
                            } @else {
                              <span class="font-medium">{{
                                (f.type === 'initials' ? 'sign.field.initial' : 'sign.field.sign')
                                  | t
                              }}</span>
                            }
                          }
                        }
                      </button>
                    }
                  }
                  @if (flagOn(doc.id, n + 1); as f) {
                    <!--
                      The "sign here" flag, like the tabs stuck on paper contracts: it sits on
                      the next field to complete and slides to the following one on the same
                      page (transform only; instant under reduced motion). Decorative: the
                      field's own label says it is pending.
                    -->
                    <span
                      aria-hidden="true"
                      class="pointer-events-none absolute top-0 left-0 z-10 flex items-center gap-1 rounded-t-sm bg-brand px-2 py-0.5 text-caption whitespace-nowrap text-on-brand transition-transform duration-(--motion-slow) ease-(--ease-standard)"
                      [style.transform]="flagPosition(f, page)"
                      data-sign-flag
                    >
                      <svg viewBox="0 0 12 12" class="size-3 fill-current" aria-hidden="true">
                        <path d="M2 1h8l-2.5 3.5L10 8H3.5v3H2z" />
                      </svg>
                      {{ flagLabel(f) | t }}
                    </span>
                  }
                </div>
              }
            </section>
          }
        </div>
      </div>
    </div>

    <!-- FR-04-023 guide; FR-04-040 finish. -->
    <div
      class="sticky bottom-0 z-20 -mx-4 flex flex-col gap-3 border-t border-line bg-surface px-4 pt-3 pb-4 sm:mx-0 sm:flex-row sm:items-center sm:justify-between sm:px-0"
    >
      <div class="flex min-w-0 flex-col gap-2 sm:max-w-80 sm:flex-1">
        <p class="text-body-sm" role="status">
          @if (env.progress.canFinish) {
            {{ 'sign.ready' | t }}
          } @else {
            {{ 'sign.progress' | t: { actual: position(), total: env.progress.total } }}
          }
        </p>
        <!-- Fields done so far, as the same indigo line as the header's progress. -->
        <span aria-hidden="true" class="block h-1 overflow-hidden rounded-pill bg-line">
          <span
            class="block h-full origin-left bg-brand transition-transform duration-(--motion-base) ease-(--ease-standard)"
            [style.transform]="'scaleX(' + done() + ')'"
          ></span>
        </span>
        <!-- The text dialog shows its own. -->
        @if (dialog()?.kind !== 'text' && error(); as e) {
          <p class="text-body-sm text-danger" role="alert">{{ e.key | t: e.params }}</p>
        }
      </div>
      <div class="flex gap-2 whitespace-nowrap">
        @if (env.progress.next) {
          <button
            stButton
            variant="secondary"
            size="lg"
            type="button"
            class="flex-1"
            (click)="next()"
          >
            {{ 'sign.next' | t }}
          </button>
        }
        <button
          stButton
          size="lg"
          type="button"
          class="flex-1"
          [disabled]="!env.progress.canFinish"
          [loading]="finishing()"
          (click)="finish()"
        >
          {{ 'sign.finish' | t }}
        </button>
      </div>
    </div>

    @let d = dialog();
    <st-adopt-signature-dialog
      [open]="d?.kind === 'adopt'"
      [kind]="d?.kind === 'adopt' ? d.signature : 'signature'"
      [signerName]="env.signer.name"
      [initials]="env.signer.defaultInitials"
      [saved]="(d?.kind === 'adopt' && env.savedSignatures?.[d.signature]) || null"
      [canRemember]="env.canRemember ?? false"
      (forgotten)="onForgotten($event)"
      (adopted)="onAdopted($event)"
      (failed)="giveUp($event)"
      (closed)="closeDialog()"
    />

    <st-dialog
      [open]="d?.kind === 'text'"
      [heading]="'sign.textTitle' | t"
      (closed)="closeDialog()"
    >
      @if (d?.kind === 'text' && d.field; as field) {
        <form class="flex flex-col gap-4" (submit)="saveText($event, field)" novalidate>
          <label class="flex flex-col gap-1">
            <span class="text-label">{{ field.label || ('field.type.text' | t) }}</span>
            <input
              stInput
              name="value"
              type="text"
              autocomplete="off"
              [value]="field.value ?? ''"
              [attr.maxlength]="field.maxLength"
              [placeholder]="field.placeholder ?? ''"
            />
            @if (field.maxLength) {
              <span class="text-caption text-ink-muted">{{
                'sign.textLimit' | t: { max: field.maxLength }
              }}</span>
            }
          </label>
          @if (error(); as e) {
            <p class="text-body-sm text-danger" role="alert" data-text-error>
              {{ e.key | t: e.params }}
            </p>
          }
          <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            @if (field.filled) {
              <button stButton variant="quiet" size="lg" type="button" (click)="clear(field)">
                {{ 'sign.clear' | t }}
              </button>
            }
            <button stButton variant="secondary" size="lg" type="button" (click)="closeDialog()">
              {{ 'sign.back' | t }}
            </button>
            <button stButton size="lg" type="submit" [loading]="busyField() === field.id">
              {{ 'sign.save' | t }}
            </button>
          </div>
        </form>
      }
    </st-dialog>

    <!-- FR-04-034: a Lista offers its options; the signer picks one. -->
    <st-dialog
      [open]="d?.kind === 'choice'"
      [heading]="'sign.choiceTitle' | t"
      (closed)="closeDialog()"
    >
      @if (d?.kind === 'choice' && d.field; as field) {
        <form class="flex flex-col gap-4" (submit)="saveChoice($event, field)" novalidate>
          <fieldset class="flex flex-col gap-2" data-choice-options>
            <legend class="mb-2 text-label">
              {{ field.label || ('field.type.dropdown' | t) }}
            </legend>
            @for (option of field.options ?? []; track option; let i = $index) {
              <label
                class="flex min-h-11 items-center gap-3 rounded-md border border-line px-3 text-body has-checked:border-brand has-checked:bg-brand-subtle"
              >
                <input
                  type="radio"
                  name="value"
                  class="size-5 accent-brand"
                  [value]="option"
                  [checked]="option === field.value"
                />
                {{ option }}
              </label>
            }
          </fieldset>
          <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            @if (field.filled) {
              <button stButton variant="quiet" size="lg" type="button" (click)="clear(field)">
                {{ 'sign.clear' | t }}
              </button>
            }
            <button stButton variant="secondary" size="lg" type="button" (click)="closeDialog()">
              {{ 'sign.back' | t }}
            </button>
            <button stButton size="lg" type="submit" [loading]="busyField() === field.id">
              {{ 'sign.save' | t }}
            </button>
          </div>
        </form>
      }
    </st-dialog>

    <st-dialog
      [open]="d?.kind === 'clear'"
      [heading]="'sign.clearTitle' | t"
      (closed)="closeDialog()"
    >
      @if (d?.kind === 'clear' && d.field; as field) {
        <p class="text-body">{{ 'sign.clearConfirm' | t }}</p>
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button stButton variant="secondary" size="lg" type="button" (click)="closeDialog()">
            {{ 'sign.back' | t }}
          </button>
          <button
            stButton
            variant="danger"
            size="lg"
            type="button"
            [loading]="busyField() === field.id"
            (click)="clear(field)"
          >
            {{ 'sign.clear' | t }}
          </button>
        </div>
      }
    </st-dialog>

    <!-- FR-04-043, BR-04-10 -->
    <st-dialog
      [open]="d?.kind === 'decline'"
      [heading]="'sign.declineTitle' | t"
      (closed)="closeDialog()"
    >
      @if (d?.kind === 'decline') {
        <form class="flex flex-col gap-4" (submit)="decline($event)" novalidate>
          <p class="text-body">{{ 'sign.declineConfirm' | t }}</p>
          <label class="flex flex-col gap-1">
            <span class="text-label">{{ 'sign.declineReason' | t }}</span>
            <textarea
              name="reason"
              rows="4"
              class="rounded-sm border border-line-control bg-surface p-3 text-body focus-ring"
              [attr.maxlength]="limits.declineReasonMaxLength"
              (input)="reason.set($any($event.target).value)"
            ></textarea>
            <span class="text-caption text-ink-muted">
              {{
                'sign.declineHint'
                  | t: { min: limits.declineReasonMinLength, max: limits.declineReasonMaxLength }
              }}
            </span>
          </label>
          @if (dialogError(); as e) {
            <p class="text-body-sm text-danger" role="alert">{{ e.key | t: e.params }}</p>
          }
          <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button stButton variant="secondary" size="lg" type="button" (click)="closeDialog()">
              {{ 'sign.back' | t }}
            </button>
            <button
              stButton
              variant="danger"
              size="lg"
              type="submit"
              [disabled]="!reasonValid()"
              [loading]="declining()"
            >
              {{ 'sign.declineSubmit' | t }}
            </button>
          </div>
        </form>
      }
    </st-dialog>
  `,
})
export class DocumentStep {
  readonly envelope = input.required<SignerEnvelope>();
  readonly envelopeChange = output<SignerEnvelope>();
  readonly finished = output<FinishResult>();
  readonly declined = output<void>();
  /** A refusal the page must handle: the link stopped working or the session ended. */
  readonly failed = output<SigningApiError>();

  protected readonly api = inject(SigningApi);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly zooms = ZOOMS;
  protected readonly limits = LIMITS;
  protected readonly zoom = signal<(typeof ZOOMS)[number]>(1);
  protected readonly dialog = signal<Dialog>(null);
  protected readonly busyField = signal<string | null>(null);
  protected readonly finishing = signal(false);
  protected readonly declining = signal(false);
  protected readonly reason = signal('');
  protected readonly error = signal<Message | null>(null);
  protected readonly dialogError = signal<Message | null>(null);
  protected readonly reasonValid = computed(() => isValidDeclineReason(this.reason()));

  protected readonly messageLabel = computed(() =>
    translate('sign.messageFrom', { remitente: this.envelope().senderName }),
  );

  /** Fields by document and page, in the guide's order so Tab follows it (FR-04-051). */
  private readonly byPage = computed(() => {
    const { fields, progress } = this.envelope();
    const rank = new Map(progress.order.map((id, i) => [id, i]));
    const map = new Map<string, SignerField[]>();
    for (const f of [...fields].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9))) {
      const key = `${f.documentId}:${f.page}`;
      map.set(key, [...(map.get(key) ?? []), f]);
    }
    return map;
  });

  private readonly sendersByPage = computed(() => {
    const map = new Map<string, SenderValue[]>();
    for (const v of this.envelope().senderValues ?? []) {
      const key = `${v.documentId}:${v.page}`;
      map.set(key, [...(map.get(key) ?? []), v]);
    }
    return map;
  });

  protected senderValuesOn(documentId: string, page: number): SenderValue[] {
    return this.sendersByPage().get(`${documentId}:${page}`) ?? [];
  }

  private readonly completedByPage = computed(() => {
    const map = new Map<string, CompletedField[]>();
    for (const c of this.envelope().completedFields ?? []) {
      const key = `${c.documentId}:${c.page}`;
      map.set(key, [...(map.get(key) ?? []), c]);
    }
    return map;
  });

  /** FR-04-025: finished signers' fields on this page. */
  protected completedOn(documentId: string, page: number): CompletedField[] {
    return this.completedByPage().get(`${documentId}:${page}`) ?? [];
  }

  /** "Campo X de Y": where the next field sits in the guide's order. */
  protected readonly position = computed(() => {
    const { order, next, total, completed } = this.envelope().progress;
    const i = next ? order.indexOf(next) : -1;
    return i >= 0 ? i + 1 : Math.min(completed + 1, total);
  });

  /** Share of the fields done, for the guide's progress line (0..1). */
  protected readonly done = computed(() => {
    const { completed, total } = this.envelope().progress;
    return total ? completed / total : 1;
  });

  /** The next field to complete, if it is on this page: where the flag goes. */
  protected flagOn(documentId: string, page: number): SignerField | null {
    const next = this.envelope().progress.next;
    return this.fieldsOn(documentId, page).find((f) => f.id === next) ?? null;
  }

  /**
   * The flag sits on the field's top-left corner. A page's height is its width
   * times a fixed ratio, so both offsets are in container-width units (cqw)
   * and the flag can move with transform alone.
   */
  protected flagPosition(f: SignerField, page: { width: number }): string {
    const y = (f.y / page.width) * 100;
    // A field in the right half gets the flag on its top-right corner, so it stays on the page.
    if (f.x + f.width / 2 > page.width / 2) {
      const right = ((f.x + f.width) / page.width) * 100;
      return `translate(${right}cqw, ${y}cqw) translate(-100%, -100%)`;
    }
    const x = (f.x / page.width) * 100;
    return `translate(${x}cqw, ${y}cqw) translateY(-100%)`;
  }

  protected flagLabel(f: SignerField): MessageKey {
    switch (f.type) {
      case 'initials':
        return 'sign.flag.initials';
      case 'text':
        return 'sign.flag.text';
      case 'checkbox':
        return 'sign.flag.checkbox';
      case 'dropdown':
        return 'sign.flag.choose';
      default:
        return 'sign.flag.signature';
    }
  }

  protected fieldsOn(documentId: string, page: number): SignerField[] {
    return this.byPage().get(`${documentId}:${page}`) ?? [];
  }

  /** Fields are stored in PDF points from the top-left of the page (FR-03-025). */
  protected box(
    f: Pick<SignerField, 'x' | 'y' | 'width' | 'height'>,
    page: { width: number; height: number },
  ): Record<string, string> {
    return {
      left: `${(f.x / page.width) * 100}%`,
      top: `${(f.y / page.height) * 100}%`,
      width: `${(f.width / page.width) * 100}%`,
      height: `${(f.height / page.height) * 100}%`,
      // Text scales with the page (container query units), so it fits the field at any zoom.
      'font-size': `${(Math.min(f.height * 0.62, 14) / page.width) * 100}cqw`,
      'line-height': '1',
    };
  }

  /** The tick's colour, once the sender chose one (FRD-09). */
  protected tick(style: FieldStyle | null | undefined): string | null {
    return style && style.colour !== DEFAULT_FIELD_STYLE.colour
      ? fieldColourCss(style.colour)
      : null;
  }

  protected fieldClass(f: SignerField): string {
    const next = this.envelope().progress.next === f.id ? ' ring-2 ring-brand' : '';
    if (f.filled && f.type !== 'checkbox')
      return `border border-success/60 bg-success-subtle/30${next}`;
    if (f.type === 'checkbox' && f.value === 'true')
      return `border-2 border-brand bg-surface text-brand${next}`;
    return f.required
      ? `border-2 border-dashed border-brand bg-brand-subtle/80 text-brand${next}`
      : `border-2 border-dashed border-line-control bg-surface/80 text-ink-muted${next}`;
  }

  protected fieldLabel(f: SignerField): string {
    const tipo = f.label || translate(TYPE_LABEL[f.type]);
    const estado =
      f.type === 'name' || f.type === 'date_signed'
        ? translate('sign.field.auto')
        : f.filled
          ? translate('sign.field.done')
          : translate(f.required ? 'sign.field.pending' : 'sign.field.optional');
    return translate('sign.field.label', { tipo, estado });
  }

  protected imageFor(f: SignerField): string | null {
    const adopted = this.envelope().signatures[f.type as SignatureKind];
    return adopted && adopted.id === f.adoptedSignatureId ? adopted.imageUrl : null;
  }

  protected zoomBy(step: 1 | -1): void {
    const i = ZOOMS.indexOf(this.zoom()) + step;
    this.zoom.set(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i))]);
  }

  /** FR-04-023: scroll to the next field still to complete and focus it. */
  protected next(id = this.envelope().progress.next): void {
    if (!id) return;
    const el = this.host.nativeElement.querySelector<HTMLElement>(`[id="field-${id}"]`);
    el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  }

  /** FR-04-030..036: what a tap on a field does. */
  protected activate(f: SignerField): void {
    this.error.set(null);
    switch (f.type) {
      case 'signature':
      case 'initials':
        if (f.filled) this.dialog.set({ kind: 'clear', field: f });
        else if (this.envelope().signatures[f.type]) void this.fill(f.id);
        else this.dialog.set({ kind: 'adopt', signature: f.type, fieldId: f.id });
        return;
      case 'text':
        this.dialog.set({ kind: 'text', field: f });
        return;
      case 'dropdown':
        this.dialog.set({ kind: 'choice', field: f });
        return;
      case 'checkbox':
        void this.fill(f.id, f.value === 'true' ? 'false' : 'true');
        return;
      default:
        return;
    }
  }

  protected openDecline(): void {
    this.reason.set('');
    this.dialogError.set(null);
    this.dialog.set({ kind: 'decline' });
  }

  protected closeDialog(): void {
    if (this.dialog()?.kind === 'text') this.error.set(null);
    this.dialog.set(null);
  }

  /** FR-04-030 → FR-04-032: the field that opened the dialog is signed with the new image. */
  protected async onAdopted(adopted: AdoptedSignature): Promise<void> {
    const d = this.dialog();
    const env = this.envelope();
    this.envelopeChange.emit({
      ...env,
      signatures: { ...env.signatures, [adopted.kind]: adopted },
    });
    this.dialog.set(null);
    if (d?.kind === 'adopt') await this.fill(d.fieldId);
  }

  protected onForgotten(kind: SignatureKind): void {
    const env = this.envelope();
    this.envelopeChange.emit({
      ...env,
      savedSignatures: { signature: null, initials: null, ...env.savedSignatures, [kind]: null },
    });
  }

  protected async saveText(event: Event, field: SignerField): Promise<void> {
    event.preventDefault();
    const value = String(new FormData(event.target as HTMLFormElement).get('value') ?? '').trim();
    if (!value) {
      if (field.filled) await this.clear(field);
      else this.dialog.set(null);
      return;
    }
    if (await this.fill(field.id, value)) this.dialog.set(null);
  }

  /** FR-04-034: the option picked; none picked leaves the field as it was. */
  protected async saveChoice(event: Event, field: SignerField): Promise<void> {
    event.preventDefault();
    const value = new FormData(event.target as HTMLFormElement).get('value');
    if (typeof value !== 'string' || value === field.value) {
      this.dialog.set(null);
      return;
    }
    if (await this.fill(field.id, value)) this.dialog.set(null);
  }

  private async fill(fieldId: string, value?: string): Promise<boolean> {
    return this.change(fieldId, () => this.api.fillField(fieldId, value));
  }

  /** FR-04-036. */
  protected async clear(field: SignerField): Promise<void> {
    if (await this.change(field.id, () => this.api.clearField(field.id))) this.dialog.set(null);
  }

  private async change(fieldId: string, call: () => Promise<FieldChange>): Promise<boolean> {
    this.busyField.set(fieldId);
    this.error.set(null);
    try {
      const { field, progress } = await call();
      const env = this.envelope();
      this.envelopeChange.emit({
        ...env,
        fields: env.fields.map((f) => (f.id === field.id ? field : f)),
        progress,
      });
      return true;
    } catch (error) {
      this.handle(error);
      return false;
    } finally {
      this.busyField.set(null);
    }
  }

  /** FR-04-040/041: the server replays a repeated finish, so a double tap signs once. */
  protected async finish(): Promise<void> {
    if (this.finishing()) return;
    this.finishing.set(true);
    this.error.set(null);
    try {
      this.finished.emit(await this.api.finish());
    } catch (error) {
      this.handle(error);
      if (error instanceof SigningApiError && error.reason === 'fieldsIncomplete') {
        this.next(String(error.params['next'] ?? '') || undefined);
      }
    } finally {
      this.finishing.set(false);
    }
  }

  protected async decline(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.reasonValid() || this.declining()) return;
    this.declining.set(true);
    this.dialogError.set(null);
    try {
      await this.api.decline(this.reason().trim());
      this.dialog.set(null);
      this.declined.emit();
    } catch (error) {
      if (this.isTerminal(error)) this.giveUp(error);
      else this.dialogError.set(errorMessage(error));
    } finally {
      this.declining.set(false);
    }
  }

  protected giveUp(error: SigningApiError): void {
    this.dialog.set(null);
    this.failed.emit(error);
  }

  private isTerminal(error: unknown): error is SigningApiError {
    return (
      error instanceof SigningApiError &&
      (!!error.linkProblem || error.reason === 'sessionRequired')
    );
  }

  private handle(error: unknown): void {
    if (this.isTerminal(error)) this.giveUp(error);
    else this.error.set(errorMessage(error));
  }
}
