import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';
import {
  DEFAULT_FIELD_STYLE,
  fieldTextFits,
  type FieldFont,
  type FieldStyle,
} from '@signatrak/shared/domain';

/** FRD-09 D2: regular, bold, italic, bold italic. */
const FONTS: Record<
  FieldFont,
  readonly [StandardFonts, StandardFonts, StandardFonts, StandardFonts]
> = {
  sans: [
    StandardFonts.Helvetica,
    StandardFonts.HelveticaBold,
    StandardFonts.HelveticaOblique,
    StandardFonts.HelveticaBoldOblique,
  ],
  serif: [
    StandardFonts.TimesRoman,
    StandardFonts.TimesRomanBold,
    StandardFonts.TimesRomanItalic,
    StandardFonts.TimesRomanBoldItalic,
  ],
  mono: [
    StandardFonts.Courier,
    StandardFonts.CourierBold,
    StandardFonts.CourierOblique,
    StandardFonts.CourierBoldOblique,
  ],
};

export function fieldFontName(style: FieldStyle): StandardFonts {
  return FONTS[style.font][(style.bold ? 1 : 0) + (style.italic ? 2 : 0)];
}

export interface FieldTextToCheck {
  text: string;
  width: number;
  height: number;
  multiline?: boolean;
  style?: FieldStyle | null;
}

/**
 * BR-09-10: whether each text prints complete at 6 pt or more, measured with
 * the fonts the sealed PDF uses.
 */
export async function fieldTextsFit(items: readonly FieldTextToCheck[]): Promise<boolean[]> {
  if (items.length === 0) return [];
  const doc = await PDFDocument.create();
  const fonts = new Map<StandardFonts, { font: PDFFont; known: Set<number> }>();
  return items.map((item) => {
    const name = fieldFontName(item.style ?? DEFAULT_FIELD_STYLE);
    let entry = fonts.get(name);
    if (!entry) {
      const font = doc.embedStandardFont(name);
      entry = { font, known: new Set(font.getCharacterSet()) };
      fonts.set(name, entry);
    }
    const { font, known } = entry;
    // pdf-lib refuses to measure a character the font lacks; an average one stands in.
    const measurable = (text: string) =>
      Array.from(text, (c) => (known.has(c.codePointAt(0) ?? 0) ? c : 'n')).join('');
    return fieldTextFits(item.text, item, { multiline: item.multiline }, (text, size) =>
      font.widthOfTextAtSize(measurable(text), size),
    );
  });
}
