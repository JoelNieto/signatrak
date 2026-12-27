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
import { ButtonDirective, IconComponent, InputDirective, TranslatePipe } from '@signatrak/web/ui';

/** "Estilo del texto" in a field's properties (FR-09-001..009). */
@Component({
  selector: 'st-field-style-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, IconComponent, InputDirective, TranslatePipe],
  host: { class: 'contents' },
  template: `
    @if (styling() !== 'none') {
      <section
        class="flex flex-col gap-4 border-t border-line pt-5"
        aria-labelledby="field-style-heading"
        data-field-style
      >
        <h3 id="field-style-heading" class="text-label">{{ 'fields.style.title' | t }}</h3>

        @if (styling() === 'text') {
          <div class="grid grid-cols-2 gap-2">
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
          </div>
          @if (look().size !== null) {
            <p class="text-caption text-ink-muted">{{ 'fields.style.sizeHint' | t }}</p>
          }
        }

        <label class="flex flex-col gap-1 text-label">
          {{ 'fields.style.colour' | t }}
          <span class="relative">
            <span
              class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 rounded-pill"
              [style.background-color]="css(look().colour)"
              aria-hidden="true"
              data-style-swatch
            ></span>
            <select
              stInput
              class="pl-9!"
              (change)="change({ colour: $any($event.target).value })"
              data-style-colour
            >
              @for (c of colours; track c) {
                <option [value]="c" [selected]="look().colour === c">
                  {{ $any('fields.style.colour.' + c) | t }}
                </option>
              }
            </select>
          </span>
        </label>

        @if (styling() === 'text') {
          <div class="flex flex-wrap gap-3">
            <div [class]="groupClass" role="group" [attr.aria-label]="'fields.style.emphasis' | t">
              @for (e of emphases; track e) {
                <button
                  type="button"
                  [class]="toggleClass"
                  [attr.aria-pressed]="look()[e]"
                  [attr.aria-label]="$any('fields.style.' + e) | t"
                  [title]="$any('fields.style.' + e) | t"
                  (click)="toggle(e)"
                  [attr.data-style-toggle]="e"
                >
                  <st-icon [name]="e" />
                </button>
              }
            </div>
            <div [class]="groupClass" role="group" [attr.aria-label]="'fields.style.align' | t">
              @for (a of aligns; track a) {
                <button
                  type="button"
                  [class]="toggleClass"
                  [attr.aria-pressed]="look().align === a"
                  [attr.aria-label]="$any('fields.style.align.' + a) | t"
                  [title]="$any('fields.style.align.' + a) | t"
                  (click)="change({ align: a })"
                  [attr.data-style-align]="a"
                >
                  <st-icon [name]="$any('align-' + a)" />
                </button>
              }
            </div>
          </div>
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

  protected readonly emphases = ['bold', 'italic'] as const;
  protected readonly groupClass =
    'flex divide-x divide-line-control rounded-sm border border-line-control';
  protected readonly toggleClass =
    'flex h-11 w-10 cursor-pointer items-center justify-center first:rounded-l-sm last:rounded-r-sm focus-ring hover:bg-surface-raised aria-pressed:bg-brand aria-pressed:text-on-brand';
  protected readonly colours = FIELD_COLOURS;
  protected readonly sizes = FIELD_TEXT_SIZES;
  protected readonly fonts = FIELD_FONTS;
  protected readonly aligns = FIELD_ALIGNS;
  protected readonly css = fieldColourCss;
  protected readonly look = computed(() => this.fieldStyle() ?? DEFAULT_FIELD_STYLE);
  protected readonly styling = computed(() => fieldStyling(this.type()));

  protected toggle(emphasis: 'bold' | 'italic'): void {
    this.change({ [emphasis]: !this.look()[emphasis] });
  }

  protected change(part: Partial<FieldStyle>): void {
    this.styleChange.emit(part);
  }
}
