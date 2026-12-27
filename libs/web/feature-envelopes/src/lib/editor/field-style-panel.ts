import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  DEFAULT_FIELD_STYLE,
  FIELD_ALIGNS,
  FIELD_COLOURS,
  FIELD_FONTS,
  FIELD_TEXT_SIZES,
  fieldColourCss,
  fieldStyling,
  type FieldStyle,
  type FieldType,
} from '@signatrak/shared/domain';
import { ButtonDirective, InputDirective, TranslatePipe } from '@signatrak/web/ui';

/** "Estilo del texto" in a field's properties (FR-09-001..009). */
@Component({
  selector: 'st-field-style-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, InputDirective, TranslatePipe],
  host: { class: 'contents' },
  template: `
    @if (styling() !== 'none') {
      <section
        class="flex flex-col gap-4 border-t border-line pt-5"
        aria-labelledby="field-style-heading"
        data-field-style
      >
        <h3 id="field-style-heading" class="text-label">{{ 'fields.style.title' | t }}</h3>

        <fieldset class="flex flex-col gap-2">
          <legend class="mb-2 text-body-sm text-ink-muted">{{ 'fields.style.colour' | t }}</legend>
          <div class="flex flex-wrap gap-2">
            @for (c of colours; track c) {
              <label
                class="relative flex h-9 cursor-pointer items-center gap-2 rounded-sm border px-2 text-body-sm has-focus-visible:outline-2 has-focus-visible:outline-focus"
                [class]="
                  look().colour === c
                    ? 'border-brand bg-brand-subtle text-brand'
                    : 'border-line-control hover:bg-surface-raised'
                "
              >
                <input
                  type="radio"
                  class="sr-only"
                  name="field-style-colour"
                  [value]="c"
                  [checked]="look().colour === c"
                  (change)="change({ colour: c })"
                />
                <span
                  class="size-4 rounded-pill"
                  [style.background-color]="css(c)"
                  aria-hidden="true"
                ></span>
                {{ $any('fields.style.colour.' + c) | t }}
              </label>
            }
          </div>
        </fieldset>

        @if (styling() === 'text') {
          <div class="flex flex-wrap gap-2">
            <button
              stButton
              [variant]="look().bold ? 'primary' : 'secondary'"
              size="sm"
              type="button"
              class="font-bold"
              [attr.aria-pressed]="look().bold"
              (click)="change({ bold: !look().bold })"
              data-style-bold
            >
              {{ 'fields.style.bold' | t }}
            </button>
            <button
              stButton
              [variant]="look().italic ? 'primary' : 'secondary'"
              size="sm"
              type="button"
              class="italic"
              [attr.aria-pressed]="look().italic"
              (click)="change({ italic: !look().italic })"
              data-style-italic
            >
              {{ 'fields.style.italic' | t }}
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <label class="flex flex-col gap-1 text-label">
              {{ 'fields.style.size' | t }}
              <select
                stInput
                (change)="change({ size: +$any($event.target).value || null })"
                data-style-size
              >
                <option value="" [selected]="look().size === null">
                  {{ 'fields.style.size.auto' | t }}
                </option>
                @for (s of sizes; track s) {
                  <option [value]="s" [selected]="look().size === s">{{ s }} pt</option>
                }
              </select>
            </label>
            <label class="flex flex-col gap-1 text-label">
              {{ 'fields.style.font' | t }}
              <select
                stInput
                (change)="change({ font: $any($event.target).value })"
                data-style-font
              >
                @for (f of fonts; track f) {
                  <option [value]="f" [selected]="look().font === f">
                    {{ $any('fields.style.font.' + f) | t }}
                  </option>
                }
              </select>
            </label>
          </div>
          @if (look().size !== null) {
            <p class="text-caption text-ink-muted">{{ 'fields.style.sizeHint' | t }}</p>
          }
          <label class="flex flex-col gap-1 text-label">
            {{ 'fields.style.align' | t }}
            <select
              stInput
              (change)="change({ align: $any($event.target).value })"
              data-style-align
            >
              @for (a of aligns; track a) {
                <option [value]="a" [selected]="look().align === a">
                  {{ $any('fields.style.align.' + a) | t }}
                </option>
              }
            </select>
          </label>
        }

        <div class="flex flex-wrap gap-2">
          @if (styling() === 'text' && canApplyToAll()) {
            <button
              stButton
              variant="secondary"
              size="sm"
              type="button"
              class="h-auto! min-h-9 py-1.5"
              (click)="applyToAll.emit()"
              data-style-apply-all
            >
              {{ 'fields.style.applyAll' | t }}
            </button>
          }
          @if (fieldStyle()) {
            <button
              stButton
              variant="quiet"
              size="sm"
              type="button"
              (click)="styleChange.emit(null)"
              data-style-reset
            >
              {{ 'fields.style.reset' | t }}
            </button>
          }
        </div>
        <p class="text-body-sm text-ink-muted empty:hidden" role="status">{{ note() }}</p>
      </section>
    }
  `,
})
export class FieldStylePanel {
  readonly type = input.required<FieldType>();
  /** Null is the default style (BR-09-08). */
  readonly fieldStyle = input.required<FieldStyle | null>();
  /** Whether the document has other fields to copy the style to (FR-09-008). */
  readonly canApplyToAll = input(false);
  /** What the last copy did. */
  readonly note = input('');
  /** Only what changed, to apply to the field as it is by then; null goes back to the default. */
  readonly styleChange = output<Partial<FieldStyle> | null>();
  readonly applyToAll = output<void>();

  protected readonly colours = FIELD_COLOURS;
  protected readonly sizes = FIELD_TEXT_SIZES;
  protected readonly fonts = FIELD_FONTS;
  protected readonly aligns = FIELD_ALIGNS;
  protected readonly css = fieldColourCss;
  protected readonly look = computed(() => this.fieldStyle() ?? DEFAULT_FIELD_STYLE);
  protected readonly styling = computed(() => fieldStyling(this.type()));

  protected change(part: Partial<FieldStyle>): void {
    this.styleChange.emit(part);
  }
}
