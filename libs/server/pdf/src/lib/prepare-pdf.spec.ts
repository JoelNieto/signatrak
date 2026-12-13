import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { degrees, PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import { looksLikePdf, preparePdf, type PdfProblem } from './prepare-pdf';
import { renderPdfPage } from './render-page';

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, '../fixtures', name)));

async function makePdf(
  build?: (doc: PDFDocument) => Promise<void> | void,
  pages = 3,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    doc.addPage([612, 792]).drawText(`Página ${i + 1}`, { x: 50, y: 700, size: 24, font });
  }
  await build?.(doc);
  return doc.save();
}

async function problemOf(
  bytes: Uint8Array,
  limits?: { maxBytes: number; maxPages: number },
): Promise<PdfProblem | null> {
  try {
    await preparePdf(bytes, limits);
    return null;
  } catch (error) {
    return (error as { problem?: PdfProblem }).problem ?? null;
  }
}

describe('preparePdf', () => {
  it('AC-03-01: measures pages in points and hashes the file', async () => {
    const bytes = await makePdf();
    const pdf = await preparePdf(bytes);
    expect(pdf.pageCount).toBe(3);
    expect(pdf.pages).toEqual([
      { width: 612, height: 792 },
      { width: 612, height: 792 },
      { width: 612, height: 792 },
    ]);
    expect(pdf.originalSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(pdf.contentSha256).toBe(pdf.originalSha256);
    expect(pdf.bytes).toBe(bytes);
    expect(pdf).toMatchObject({ hasExistingSignatures: false, formsFlattened: false });
  });

  it('FR-03-025: reports pages as displayed, with rotation applied', async () => {
    const pdf = await preparePdf(
      await makePdf((d) => void d.getPage(0).setRotation(degrees(90)), 1),
    );
    expect(pdf.pages).toEqual([{ width: 792, height: 612 }]);
  });

  it('BR-03-02: type by content, not by extension', async () => {
    expect(looksLikePdf(new TextEncoder().encode('PK\u0003\u0004 word document'))).toBe(false);
    expect(await problemOf(new TextEncoder().encode('Hola, no soy un PDF'))).toBe('notPdf');
    expect(await problemOf(new Uint8Array())).toBe('empty');
  });

  it('AC-03-02 / FR-03-004: refuses encrypted PDFs, even with only an owner password', async () => {
    expect(await problemOf(fixture('encrypted.pdf'))).toBe('encrypted');
    expect(await problemOf(fixture('owner-password-only.pdf'))).toBe('encrypted');
  });

  it('FR-03-004: refuses corrupt files', async () => {
    const corrupt = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Type /Catalog >> garbage');
    expect(await problemOf(corrupt)).toBe('corrupt');
  });

  it('BR-03-01: enforces the size and page limits', async () => {
    const bytes = await makePdf(undefined, 3);
    expect(await problemOf(bytes, { maxBytes: 100, maxPages: 200 })).toBe('tooLarge');
    expect(await problemOf(bytes, { maxBytes: 10_000_000, maxPages: 2 })).toBe('tooManyPages');
  });

  it('FR-03-005: flattens fillable form fields', async () => {
    const bytes = await makePdf((doc) => {
      const field = doc.getForm().createTextField('cliente');
      field.setText('Comercial Istmo, S.A.');
      field.addToPage(doc.getPage(0), { x: 50, y: 500, width: 200, height: 20 });
    });
    const pdf = await preparePdf(bytes);
    expect(pdf.formsFlattened).toBe(true);
    expect(pdf.contentSha256).not.toBe(pdf.originalSha256);
    const reloaded = await PDFDocument.load(pdf.bytes);
    expect(reloaded.getForm().getFields()).toHaveLength(0);
  });

  it('FR-03-004: accepts PDFs with digital signatures, flagged and untouched', async () => {
    const bytes = await makePdf((doc) => {
      const page = doc.getPage(0);
      const sig = doc.context.obj({
        Type: 'Sig',
        Filter: 'Adobe.PPKLite',
        SubFilter: 'adbe.pkcs7.detached',
        Contents: PDFString.of('00'),
      });
      const widget = doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Widget',
          FT: 'Sig',
          T: PDFString.of('Firma1'),
          Rect: [50, 50, 200, 100],
          F: 4,
          P: page.ref,
          V: doc.context.register(sig),
        }),
      );
      page.node.set(PDFName.of('Annots'), doc.context.obj([widget]));
      doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [widget], SigFlags: 3 }));
    });
    const pdf = await preparePdf(bytes);
    expect(pdf.hasExistingSignatures).toBe(true);
    expect(pdf.bytes).toBe(bytes);
  });
});

describe('renderPdfPage (FR-03-003)', () => {
  it('renders a page to PNG with the page aspect ratio', async () => {
    const page = await renderPdfPage(await makePdf(), 2, 800);
    expect(page.png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(page.height).toBe(800);
    expect(page.width).toBe(Math.ceil((612 / 792) * 800));
  });

  it('refuses pages that do not exist', async () => {
    await expect(renderPdfPage(await makePdf(), 4)).rejects.toThrow(RangeError);
  });
});
