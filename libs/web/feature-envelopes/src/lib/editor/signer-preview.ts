import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { formatSigningDate } from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import { FieldText, signerTone, TranslatePipe } from '@signatrak/web/ui';
import type { EditorModel } from './editor-backend';
import type { EditorField } from './field-editor-state';
import { flattenPages, type NavPage } from './page-navigation';
import { PageImage } from './page-image';

/** What the preview needs of a field: where it is, whose it is and how it reads. */
export type PreviewField = Pick<
  EditorField,
  | 'documentId'
  | 'recipientId'
  | 'type'
  | 'page'
  | 'x'
  | 'y'
  | 'width'
  | 'height'
  | 'required'
  | 'label'
  | 'placeholder'
  | 'style'
>;

/**
 * Vista previa como firmante: the documents as one signer will see them, with
 * only their fields, drawn as the signing page draws them (FR-04-030..034):
 * Firma and Iniciales to sign, Texto to write, Nombre and Fecha filled in.
 * Read-only; it helps the sender catch a field given to the wrong person.
 */
@Component({
  selector: 'st-signer-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FieldText, PageImage, TranslatePipe],
  host: { class: 'flex flex-col gap-4' },
  template: `
    <!-- Whose eyes: one pill per signer, in their colour. -->
    <div
      class="flex flex-wrap items-center gap-2"
      role="radiogroup"
      [attr.aria-label]="'preview.signer' | t"
    >
      @for (s of signers(); track s.id; let n = $index) {
        <label
          class="flex h-9 cursor-pointer items-center gap-2 rounded-pill border px-3 text-label has-focus-visible:outline-2 has-focus-visible:outline-focus"
          [class]="
            s.id === signerId()
              ? 'border-brand bg-brand-subtle text-brand'
              : 'border-line text-ink-muted hover:bg-surface-raised'
          "
        >
          <input
            type="radio"
            class="sr-only"
            name="st-preview-signer"
            [checked]="s.id === signerId()"
            (change)="signerId.set(s.id)"
          />
          <span
            class="grid size-5 place-items-center rounded-full text-caption"
            [class]="tone(s.colour).badge"
            aria-hidden="true"
            >{{ n + 1 }}</span
          >
          {{ s.name }}
        </label>
      }
    </div>

    @if (signer(); as s) {
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p
          class="text-body-sm"
          [class]="mine().length === 0 ? 'text-danger' : 'text-ink-muted'"
          role="status"
        >
          {{ summary() }}
        </p>
        <label class="flex items-center gap-2 text-body-sm">
          <input
            type="checkbox"
            class="size-4 accent-brand focus-ring"
            [checked]="onlyTheirs()"
            (change)="onlyTheirs.set($any($event.target).checked)"
            data-only-theirs
          />
          {{ 'preview.onlyTheirs' | t }}
        </label>
      </div>

      <!-- The page as the signing page frames it: the PDF on surface-sunken. -->
      <div class="flex flex-col items-center gap-6 rounded-lg bg-surface-sunken p-4 sm:p-6">
        @for (p of shown(); track p.index) {
          <section
            class="flex w-full max-w-3xl flex-col gap-2"
            [attr.aria-label]="pageLabel(p)"
            data-preview-page
          >
            <h3 class="text-caption text-ink-muted">{{ pageLabel(p) }}</h3>
            <div
              class="@container relative w-full border border-line bg-surface"
              [style.aspect-ratio]="p.size.width + ' / ' + p.size.height"
            >
              <st-page-image [documentId]="p.documentId" [page]="p.page" />
              @for (f of fieldsOn(p); track $index) {
                <span
                  class="absolute flex items-center overflow-hidden rounded-sm text-[clamp(10px,2.2cqw,15px)]"
                  [class]="fieldClass(f)"
                  [style.left.%]="(f.x / p.size.width) * 100"
                  [style.top.%]="(f.y / p.size.height) * 100"
                  [style.width.%]="(f.width / p.size.width) * 100"
                  [style.height.%]="(f.height / p.size.height) * 100"
                  data-preview-field
                >
                  @if (f.type === 'name' || f.type === 'date_signed') {
                    <!-- FR-09-022: filled by the system, in its own style. -->
                    <st-field-text
                      [text]="fieldText(f, s.name)"
                      [fieldStyle]="f.style"
                      [width]="f.width"
                      [height]="f.height"
                      [pageWidth]="p.size.width"
                    />
                  } @else {
                    {{ fieldText(f, s.name) }}
                  }
                </span>
              }
            </div>
          </section>
        } @empty {
          <p class="py-8 text-body-sm text-ink-muted">{{ 'preview.noPages' | t }}</p>
        }
      </div>
    } @else {
      <p class="text-body-sm text-ink-muted">{{ 'preview.noSigners' | t }}</p>
    }
  `,
})
export class SignerPreview {
  readonly envelope = input.required<EditorModel>();
  /** The fields to show: the editor's own (unsaved included), else the saved ones. */
  readonly fields = input.required<readonly PreviewField[]>();
  /** The signer shown first; the first signer if none. */
  readonly initialSigner = input<string | null>(null);

  protected readonly signers = computed(() =>
    this.envelope().recipients.filter((r) => r.type === 'signer'),
  );
  protected readonly signerId = linkedSignal(() => {
    const wanted = this.initialSigner();
    return this.signers().find((s) => s.id === wanted)?.id ?? this.signers()[0]?.id ?? null;
  });
  protected readonly signer = computed(() => this.signers().find((s) => s.id === this.signerId()));
  /** Off by default: the signer receives every page, so the preview shows them all. */
  protected readonly onlyTheirs = linkedSignal({ source: this.signerId, computation: () => false });

  private readonly pages = computed(() => flattenPages(this.envelope().documents));
  protected readonly mine = computed(() =>
    this.fields().filter((f) => f.recipientId === this.signerId()),
  );
  private readonly byPage = computed(() => {
    const map = new Map<string, PreviewField[]>();
    for (const f of this.mine()) {
      const key = `${f.documentId}:${f.page}`;
      map.set(key, [...(map.get(key) ?? []), f]);
    }
    return map;
  });
  protected readonly shown = computed(() =>
    this.onlyTheirs() ? this.pages().filter((p) => this.fieldsOn(p).length > 0) : this.pages(),
  );
  protected readonly summary = computed(() => {
    const s = this.signer();
    if (!s) return '';
    const n = this.mine().length;
    if (n === 0) return translate('preview.summaryNone', { nombre: s.name });
    const pages = this.pages().filter((p) => this.fieldsOn(p).length > 0).length;
    return translate(n === 1 ? 'preview.summaryOne' : 'preview.summary', {
      nombre: s.name,
      n,
      paginas: pages,
      total: this.pages().length,
    });
  });
  private readonly today = formatSigningDate(new Date());

  protected fieldsOn(p: NavPage): PreviewField[] {
    return this.byPage().get(`${p.documentId}:${p.page}`) ?? [];
  }

  protected tone(colour: string | null | undefined) {
    return signerTone(colour ?? null);
  }

  protected pageLabel(p: NavPage): string {
    return translate('sign.page', { documento: p.documentName, n: p.page, total: p.pageCount });
  }

  /** As the signing page styles a field that is still to fill (document.step.ts). */
  protected fieldClass(f: PreviewField): string {
    if (f.type === 'name' || f.type === 'date_signed') {
      return 'border border-dashed border-line-control bg-surface-sunken/70 px-1 text-ink-muted';
    }
    const layout = f.type === 'text' ? 'justify-start px-1' : 'justify-center';
    return f.required
      ? `${layout} border-2 border-dashed border-brand bg-brand-subtle/80 font-medium text-brand`
      : `${layout} border-2 border-dashed border-line-control bg-surface/80 text-ink-muted`;
  }

  /** What the signer reads in the field before acting on it. */
  protected fieldText(f: PreviewField, name: string): string {
    switch (f.type) {
      case 'name':
        return name;
      case 'date_signed':
        return this.today;
      case 'signature':
        return translate('sign.field.sign');
      case 'initials':
        return translate('sign.field.initial');
      case 'text':
        return f.placeholder || translate('sign.field.write');
      default:
        return '';
    }
  }
}
