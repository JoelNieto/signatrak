import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { openWithPdfJs } from './pdfjs';
import { watermarkTestPdf } from './test-watermark';

async function pagesText(bytes: Uint8Array): Promise<string[]> {
  const { pdf, close } = await openWithPdfJs(bytes);
  try {
    const out: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      out.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' '));
    }
    return out;
  } finally {
    await close();
  }
}

describe('test watermark (FRD-08 D4)', () => {
  it('AC-08-05: every page says PRUEBA — sin validez legal, twice', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    doc.addPage([842, 595]);
    const marked = await watermarkTestPdf(await doc.save());
    const pages = await pagesText(marked.bytes);
    expect(pages).toHaveLength(2);
    for (const text of pages) {
      expect(text.match(/PRUEBA — sin validez legal/g)).toHaveLength(2);
    }
    expect(marked.sha256).toBe(createHash('sha256').update(marked.bytes).digest('hex'));
  });
});
