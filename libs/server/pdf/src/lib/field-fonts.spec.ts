import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { DEFAULT_FIELD_STYLE } from '@signatrak/shared/domain';
import { checkFieldTexts, unprintableIn } from './field-fonts';
import { flattenFields } from './flatten';
import { openWithPdfJs } from './pdfjs';

const one = async (item: Parameters<typeof checkFieldTexts>[0][number]) =>
  (await checkFieldTexts([item]))[0].fits;

describe('checkFieldTexts (BR-09-10, BR-09-11)', () => {
  it('measures with the font and style that will print', async () => {
    const box = { text: 'iiiiiiiiiiiiiiiiiiiiiiiiiiiiii', width: 60, height: 20 };
    expect(await one(box)).toBe(true);
    // The same letters are much wider in Mono.
    expect(await one({ ...box, style: { ...DEFAULT_FIELD_STYLE, font: 'mono' } })).toBe(false);
  });

  it('names the characters that cannot print, each once, as the reader sees them', async () => {
    const box = { width: 300, height: 20 };
    const texts = ['Łukasz Ñandú ≥ 5', 'Иван', 'Ana 😀 y 👨‍👩‍👧 y 😀', '李 Pérez', 'Pe\u0301rez\u200b'];
    const found = await checkFieldTexts(texts.map((text) => ({ ...box, text })));
    expect(found.map((f) => f.unprintable)).toEqual([[], [], ['😀', '👨‍👩‍👧'], ['李'], []]);
    expect(await unprintableIn(['Ana', 'Ana 😀'])).toEqual([[], ['😀']]);
  });
});

it('BR-09-04: the PDF prints every line of a value that is far too long', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  const text = Array.from({ length: 40 }, (_, i) => `cláusula-${i + 1}`).join('\n');
  const { bytes } = await flattenFields(await doc.save(), [
    { page: 1, x: 50, y: 50, width: 200, height: 40, kind: 'text', text, multiline: true },
  ]);
  const opened = await openWithPdfJs(bytes);
  const { items } = await (await opened.pdf.getPage(1)).getTextContent();
  await opened.close();
  const printed = items.flatMap((i) => ('str' in i && i.str ? [i] : []));
  expect(printed.map((i) => i.str)).toEqual(text.split('\n'));
  // All of them inside the box: its bottom is 702 pt up the page.
  expect(Math.min(...printed.map((i) => i.transform[5]))).toBeGreaterThanOrEqual(702);
});

describe('characters the standard fonts lack (BR-09-11)', () => {
  async function print(text: string, style = DEFAULT_FIELD_STYLE) {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    const { bytes } = await flattenFields(await doc.save(), [
      { page: 1, x: 50, y: 50, width: 300, height: 20, kind: 'text', text, style },
    ]);
    const opened = await openWithPdfJs(bytes);
    const { items } = await (await opened.pdf.getPage(1)).getTextContent();
    await opened.close();
    return {
      text: items.map((i) => ('str' in i ? i.str : '')).join(''),
      raw: new TextDecoder('latin1').decode(bytes),
    };
  }

  it.each(['sans', 'serif', 'mono'] as const)(
    'AC-09-13: prints them, asked for in %s',
    async (font) => {
      const text = 'Łukasz Žižek, Ион, x ≥ 5';
      const printed = await print(text, { ...DEFAULT_FIELD_STYLE, font, bold: true });
      expect(printed.text).toBe(text);
      expect(printed.raw).toContain('LiberationSans-Bold');
    },
  );

  it('keeps the standard font for everything else', async () => {
    const printed = await print('Ñandú “x” – € ½');
    expect(printed.text).toBe('Ñandú “x” – € ½');
    expect(printed.raw).not.toContain('Liberation');
  });

  it('shows □ instead of failing for what no font has', async () => {
    expect((await print('Ana 😀 李')).text).toBe('Ana □ □');
  });

  it('the fallback font has every character of the standard ones', async () => {
    const doc = await PDFDocument.create();
    const known = doc.embedStandardFont(StandardFonts.Helvetica).getCharacterSet();
    // With Ł the whole text goes to the fallback font.
    const text = `Ł${String.fromCodePoint(...known)}`;
    expect(await unprintableIn([text])).toEqual([[]]);
  });
});
