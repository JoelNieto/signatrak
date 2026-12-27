import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  DEFAULT_FIELD_STYLE,
  FIELD_LINE_SPACING,
  FIELD_TEXT_PADDING,
  fieldColourCss,
  layoutFieldText,
  type FieldFont,
  type FieldStyle,
  type TextWidth,
} from '@signatrak/shared/domain';

/** The screen's equivalents of the PDF fonts (FRD-09 D2). */
const FONT_FAMILY: Record<FieldFont, string> = {
  sans: 'Helvetica, Arial, sans-serif',
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};

const MEASURED_AT = 100;
let canvas: CanvasRenderingContext2D | null | undefined;

/** Measures with the font the browser really has, so what it shows fits the box. */
function widthIn(style: FieldStyle): TextWidth {
  canvas ??=
    typeof CanvasRenderingContext2D === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d');
  const context = canvas;
  if (!context) return (text, size) => text.length * size * 0.5;
  const font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${MEASURED_AT}px ${FONT_FAMILY[style.font]}`;
  return (text, size) => {
    context.font = font;
    return (context.measureText(text).width * size) / MEASURED_AT;
  };
}

/**
 * FR-09-020: a field's value on the page as the sealed PDF prints it, with the
 * same layout rule. It fills its parent, which has the field's box; the page is
 * the container the sizes follow, so the text scales with the zoom.
 */
@Component({
  selector: 'st-field-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'pointer-events-none absolute inset-0 flex flex-col overflow-hidden',
    '[style]': 'styles()',
  },
  template: `@for (line of layout().lines; track $index) {
    <span class="block min-h-[1lh] whitespace-pre">{{ line }}</span>
  }`,
})
export class FieldText {
  readonly text = input.required<string>();
  /** Null is the default style (BR-09-08). */
  readonly fieldStyle = input<FieldStyle | null | undefined>(null);
  /** The field's box, in PDF points. */
  readonly width = input.required<number>();
  readonly height = input.required<number>();
  /** The page's width, in PDF points. */
  readonly pageWidth = input.required<number>();
  readonly multiline = input(false);

  private readonly look = computed(() => this.fieldStyle() ?? DEFAULT_FIELD_STYLE);
  protected readonly layout = computed(() =>
    layoutFieldText(
      this.text(),
      { width: this.width(), height: this.height() },
      { size: this.look().size, multiline: this.multiline() },
      widthIn(this.look()),
    ),
  );
  protected readonly styles = computed(() => {
    const look = this.look();
    const cqw = (points: number) => `${(points / this.pageWidth()) * 100}cqw`;
    return {
      color: fieldColourCss(look.colour),
      'font-family': FONT_FAMILY[look.font],
      'font-weight': look.bold ? '700' : '400',
      'font-style': look.italic ? 'italic' : 'normal',
      'font-size': cqw(this.layout().size),
      'line-height': String(FIELD_LINE_SPACING),
      'text-align': look.align,
      'justify-content': this.multiline() ? 'flex-start' : 'center',
      padding: `0 ${cqw(FIELD_TEXT_PADDING)}`,
    };
  });
}
