import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { degrees, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { flattenFields, wrapText, type FlattenField } from './flatten';
import { renderPdfPage } from './render-page';

async function solidPng(): Promise<Uint8Array> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(40, 20);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 40, 20);
  return canvas.encode('png');
}

/** The grey level (0 black, 255 white) at a point in display space, from a render at 1 px per point. */
async function inkAt(bytes: Uint8Array, x: number, y: number, size: number): Promise<number> {
  const page = await renderPdfPage(bytes, 1, size);
  const { loadImage, createCanvas } = await import('@napi-rs/canvas');
  const image = await loadImage(page.png);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const [r] = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
  return r;
}

/** The darkest grey level inside a display-space rectangle. */
async function darkestIn(
  bytes: Uint8Array,
  rect: { x: number; y: number; width: number; height: number },
): Promise<number> {
  const page = await renderPdfPage(bytes, 1, 792);
  const { loadImage, createCanvas } = await import('@napi-rs/canvas');
  const image = await loadImage(page.png);
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(rect.x, rect.y, rect.width, rect.height);
  let darkest = 255;
  for (let i = 0; i < data.length; i += 4) darkest = Math.min(darkest, data[i]);
  return darkest;
}

describe('flattenFields', () => {
  it.each([0, 90, 180, 270])(
    'FR-06-011: draws a signature where it was shown on a page rotated %i° with an offset crop box',
    async (rotation) => {
      const doc = await PDFDocument.create();
      const page = doc.addPage([600, 800]);
      page.setCropBox(50, 100, 400, 500); // shown: 400 × 500 before rotation
      page.setRotation(degrees(rotation));
      const original = await doc.save();
      const displayW = rotation % 180 === 0 ? 400 : 500;
      const displayH = rotation % 180 === 0 ? 500 : 400;

      const field: FlattenField = {
        page: 1,
        x: 40,
        y: 60,
        width: 80,
        height: 40,
        kind: 'image',
        png: await solidPng(),
      };
      const { bytes } = await flattenFields(original, [field]);
      const size = Math.max(displayW, displayH); // 1 render px per point
      expect(await inkAt(bytes, 80, 80, size)).toBeLessThan(60); // inside the field
      expect(await inkAt(bytes, 20, 20, size)).toBeGreaterThan(200); // outside it
      expect(await inkAt(bytes, displayW - 20, displayH - 20, size)).toBeGreaterThan(200);
    },
  );

  it('FR-06-011: draws text and a tick, removes annotations and the form, and hashes the result', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('Contrato', { x: 50, y: 740, size: 18, font });
    doc
      .getForm()
      .createTextField('nombre')
      .addToPage(page, { x: 50, y: 600, width: 200, height: 20 });
    const original = await doc.save();

    const { bytes, sha256 } = await flattenFields(original, [
      { page: 1, x: 50, y: 100, width: 200, height: 20, kind: 'text', text: 'Ana Pérez Núñez' },
      { page: 1, x: 300, y: 100, width: 20, height: 20, kind: 'check' },
    ]);

    expect(sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    const out = await PDFDocument.load(bytes);
    expect(out.catalog.get(PDFName.of('AcroForm'))).toBeUndefined();
    expect(out.getPage(0).node.get(PDFName.of('Annots'))).toBeUndefined();
    expect(await inkAt(bytes, 310, 113, 792)).toBeLessThan(160); // the tick's stroke
    expect(await inkAt(bytes, 400, 300, 792)).toBeGreaterThan(200);
  });

  it('FR-05-057: wraps a multi-line sender value inside its box, top-down', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    const { bytes } = await flattenFields(await doc.save(), [
      {
        page: 1,
        x: 50,
        y: 100,
        width: 120,
        height: 60,
        kind: 'text',
        text: 'MMMMMMMM MMMMMMMM\nMMMMMMMM',
        multiline: true,
      },
    ]);
    // Three lines of about 13 points from the top: ink in the first and third bands.
    expect(await darkestIn(bytes, { x: 50, y: 100, width: 120, height: 13 })).toBeLessThan(160);
    expect(await darkestIn(bytes, { x: 50, y: 127, width: 120, height: 12 })).toBeLessThan(160);
    expect(await darkestIn(bytes, { x: 50, y: 145, width: 120, height: 15 })).toBeGreaterThan(200);
    expect(await darkestIn(bytes, { x: 175, y: 100, width: 100, height: 60 })).toBeGreaterThan(200);
  });

  it('wraps at word boundaries and keeps line breaks', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const room = font.widthOfTextAtSize('uno dos', 10);
    expect(wrapText(font, 'uno dos tres\ncuatro', 10, room)).toEqual(['uno dos', 'tres', 'cuatro']);
  });

  it('refuses a field on a page that does not exist', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    await expect(
      flattenFields(await doc.save(), [
        { page: 2, x: 0, y: 0, width: 10, height: 10, kind: 'check' },
      ]),
    ).rejects.toThrow(/missing page 2/);
  });
});

describe('flattenFields preview options (FR-03-028, BR-03-14)', () => {
  async function blankPage(): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    return doc.save();
  }

  it('draws a dashed outline along each field box', async () => {
    const box = { page: 1, x: 100, y: 200, width: 150, height: 40 };
    const plain = await flattenFields(await blankPage(), [{ ...box, kind: 'text', text: '' }]);
    const outlined = await flattenFields(await blankPage(), [{ ...box, kind: 'text', text: '' }], {
      outlines: true,
    });
    const edge = { x: 100, y: 199, width: 150, height: 3 };
    expect(await darkestIn(plain.bytes, edge)).toBe(255);
    expect(await darkestIn(outlined.bytes, edge)).toBeLessThan(230);
  });

  it('prints the mark at the top of every page', async () => {
    const top = { x: 200, y: 0, width: 212, height: 20 };
    const marked = await flattenFields(await blankPage(), [], {
      mark: 'Vista previa: sin validez',
    });
    expect(await darkestIn(marked.bytes, top)).toBeLessThan(200);
    const plain = await flattenFields(await blankPage(), []);
    expect(await darkestIn(plain.bytes, top)).toBe(255);
  });
});
