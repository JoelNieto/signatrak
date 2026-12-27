import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';
import { printableText } from '@signatrak/shared/domain';
import { standardFontDataUrl } from './pdfjs';

/** Shown for a character neither font has, so sealing never fails on a text. */
const MISSING = '□';

type FallbackName = 'Regular' | 'Bold' | 'Italic' | 'BoldItalic';

/** Liberation Sans in the same weight and slant; its letters are as wide as Helvetica's. */
function fallbackFor(name: StandardFonts): FallbackName {
  const bold = name.includes('Bold');
  const italic = /Oblique|Italic/.test(name);
  if (bold) return italic ? 'BoldItalic' : 'Bold';
  return italic ? 'Italic' : 'Regular';
}

const files = new Map<FallbackName, Promise<Uint8Array>>();

/** The font files pdf.js already ships. */
function fallbackFile(name: FallbackName): Promise<Uint8Array> {
  let file = files.get(name);
  if (!file) {
    file = readFile(join(standardFontDataUrl(), `LiberationSans-${name}.ttf`));
    // A failed read is tried again next time.
    file.catch(() => files.delete(name));
    files.set(name, file);
  }
  return file;
}

interface LoadedFont {
  font: PDFFont;
  known: ReadonlySet<number>;
}

const covers = (known: ReadonlySet<number>, text: string) =>
  Array.from(text).every((c) => c === '\n' || c === '\r' || c === '\t' || known.has(codeOf(c)));

const codeOf = (c: string) => c.codePointAt(0) ?? 0;

/**
 * BR-09-11: the fonts of one PDF. A text the standard font cannot write (Ł, Я,
 * ≥) is drawn whole in Liberation Sans; everything else stays as it was. Each
 * font used is added to the file once.
 */
export class TextFonts {
  private readonly standard = new Map<StandardFonts, LoadedFont>();
  private readonly fallback = new Map<FallbackName, LoadedFont>();

  constructor(private readonly doc: PDFDocument) {}

  get(name: StandardFonts): LoadedFont {
    let loaded = this.standard.get(name);
    if (!loaded) {
      const font = this.doc.embedStandardFont(name);
      loaded = { font, known: new Set(font.getCharacterSet()) };
      this.standard.set(name, loaded);
    }
    return loaded;
  }

  /** Adds the fallback font if this text needs it; `pick` can then use it. */
  async load(name: StandardFonts, text: string): Promise<void> {
    const fallback = fallbackFor(name);
    if (this.fallback.has(fallback) || covers(this.get(name).known, printableText(text))) return;
    this.doc.registerFontkit(fontkit);
    const font = await this.doc.embedFont(await fallbackFile(fallback), { subset: true });
    this.fallback.set(fallback, { font, known: new Set(font.getCharacterSet()) });
  }

  /** The font for a text, and the text as that font can write it. */
  pick(name: StandardFonts, raw: string): { font: PDFFont; text: string } {
    const text = printableText(raw);
    const standard = this.get(name);
    if (covers(standard.known, text)) return { font: standard.font, text };
    const { font, known } = this.fallback.get(fallbackFor(name)) ?? standard;
    const missing = known.has(codeOf(MISSING)) ? MISSING : '?';
    return {
      font,
      text: Array.from(text, (c) => (covers(known, c) ? c : missing)).join(''),
    };
  }

  /** The characters of a text that would not print, each once, as the reader sees them. */
  unprintable(name: StandardFonts, raw: string): string[] {
    const { known } = this.get(name);
    if (covers(known, printableText(raw))) return [];
    const fallback = this.fallback.get(fallbackFor(name))?.known ?? known;
    const seen = new Set<string>();
    for (const { segment } of new Intl.Segmenter('es').segment(raw.normalize('NFC'))) {
      if (!covers(fallback, printableText(segment))) seen.add(segment);
    }
    return [...seen];
  }
}
