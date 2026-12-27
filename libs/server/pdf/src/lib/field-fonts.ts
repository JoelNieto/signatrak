import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  DEFAULT_FIELD_STYLE,
  fieldTextFits,
  type FieldFont,
  type FieldStyle,
} from '@signatrak/shared/domain';
import { TextFonts } from './text-fonts';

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

export interface FieldTextCheck {
  /** BR-09-10: it prints complete at 6 pt or more. */
  fits: boolean;
  /** BR-09-11: the characters no font of ours can print. */
  unprintable: string[];
}

/** BR-09-10, BR-09-11: how each text would print, with the fonts the sealed PDF uses. */
export async function checkFieldTexts(
  items: readonly FieldTextToCheck[],
): Promise<FieldTextCheck[]> {
  if (items.length === 0) return [];
  const fonts = new TextFonts(await PDFDocument.create());
  const checks: FieldTextCheck[] = [];
  for (const item of items) {
    const name = fieldFontName(item.style ?? DEFAULT_FIELD_STYLE);
    await fonts.load(name, item.text);
    const { font, text } = fonts.pick(name, item.text);
    checks.push({
      fits: fieldTextFits(text, item, { multiline: item.multiline }, (t, size) =>
        font.widthOfTextAtSize(t, size),
      ),
      unprintable: fonts.unprintable(name, item.text),
    });
  }
  return checks;
}

/** BR-09-11: the characters of each text that would not print. */
export async function unprintableIn(texts: readonly string[]): Promise<string[][]> {
  if (texts.length === 0) return [];
  const fonts = new TextFonts(await PDFDocument.create());
  await fonts.load(StandardFonts.Helvetica, texts.join(''));
  return texts.map((text) => fonts.unprintable(StandardFonts.Helvetica, text));
}
