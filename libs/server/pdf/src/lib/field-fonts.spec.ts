import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { DEFAULT_FIELD_STYLE } from '@signatrak/shared/domain';
import { fieldTextsFit } from './field-fonts';
import { flattenFields } from './flatten';
import { openWithPdfJs } from './pdfjs';

const one = async (item: Parameters<typeof fieldTextsFit>[0][number]) =>
  (await fieldTextsFit([item]))[0];

describe('fieldTextsFit (BR-09-10)', () => {
  it('measures with the font and style that will print', async () => {
    const box = { text: 'iiiiiiiiiiiiiiiiiiiiiiiiiiiiii', width: 60, height: 20 };
    expect(await one(box)).toBe(true);
    // The same letters are much wider in Mono.
    expect(await one({ ...box, style: { ...DEFAULT_FIELD_STYLE, font: 'mono' } })).toBe(false);
  });

  it('does not fail on characters the fonts lack', async () => {
    expect(await one({ text: 'Ana 😀 Łuk', width: 150, height: 20 })).toBe(true);
    expect(await one({ text: '😀'.repeat(200), width: 150, height: 20 })).toBe(false);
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
