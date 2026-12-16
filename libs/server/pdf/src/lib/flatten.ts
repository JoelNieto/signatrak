import { createHash } from 'node:crypto';
import {
  concatTransformationMatrix,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import { openWithPdfJs } from './pdfjs';

/** A completed field to draw on the page (FR-06-011). Position as stored (FR-03-025). */
export interface FlattenField {
  /** 1-based page number. */
  page: number;
  /** PDF points, top-left origin, on the page as displayed (crop box, rotation applied). */
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'image' | 'text' | 'check';
  /** `image`: PNG bytes of the adopted signature or initials. */
  png?: Uint8Array;
  /** `text`: Nombre, Fecha de firma, Texto or a sender value (FR-05-057). */
  text?: string;
  /** `text`: keep line breaks and wrap to the box (a multi-line sender Texto). */
  multiline?: boolean;
}

/** FR-03-028, BR-03-14: the extras a preview draws on top of the printed fields. */
export interface FlattenOptions {
  /** A thin dashed outline around each field's box. */
  outlines?: boolean;
  /** Text printed at the top of every page («Vista previa: sin validez»). */
  mark?: string;
}

export interface FlattenedPdf {
  bytes: Uint8Array;
  /** SHA-256 hex of `bytes` (Document.completedSha256). */
  sha256: string;
}

type Matrix = [number, number, number, number, number, number];

const INK = rgb(0.08, 0.1, 0.16);
const TEXT_PADDING = 2;
const MAX_TEXT_SIZE = 11;

/**
 * FR-06-011: draws each completed field into the page content and removes form
 * fields and annotations, so nothing in the result can be edited or toggled.
 * Fields are placed in the same "as displayed" space the editor and the
 * signer page use, so a rotated or cropped page comes out where it was shown.
 */
export async function flattenFields(
  pdfBytes: Uint8Array,
  fields: readonly FlattenField[],
  options: FlattenOptions = {},
): Promise<FlattenedPdf> {
  const toPdf = await displayToPdfMatrices(pdfBytes);
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();

  for (const field of fields) {
    const page = pages[field.page - 1];
    const matrix = toPdf[field.page - 1];
    if (!page || !matrix) throw new Error(`field on missing page ${field.page}`);
    const displayHeight = matrix.displayHeight;
    // Bottom-up box in display space; the matrix maps it onto the PDF page.
    const box = {
      x: field.x,
      y: displayHeight - field.y - field.height,
      width: field.width,
      height: field.height,
    };
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix.m));
    if (field.kind === 'image' && field.png) {
      await drawImage(doc, page, box, field.png);
    } else if (field.kind === 'text' && field.text) {
      if (field.multiline) drawLines(page, font, box, field.text);
      else drawText(page, font, box, field.text);
    } else if (field.kind === 'check') {
      drawCheck(page, box);
    }
    if (options.outlines) drawOutline(page, box);
    page.pushOperators(popGraphicsState());
  }

  if (options.mark) {
    for (const [i, page] of pages.entries()) {
      const matrix = toPdf[i];
      if (!matrix) continue;
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix.m));
      drawMark(page, font, matrix, options.mark);
      page.pushOperators(popGraphicsState());
    }
  }

  for (const page of pages) page.node.delete(PDFName.of('Annots'));
  doc.catalog.delete(PDFName.of('AcroForm'));

  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function drawImage(
  doc: PDFDocument,
  page: PDFPage,
  box: { x: number; y: number; width: number; height: number },
  png: Uint8Array,
): Promise<void> {
  const image = await doc.embedPng(png);
  // Fit inside the box, keeping proportions, centred.
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  });
}

function drawText(
  page: PDFPage,
  font: PDFFont,
  box: { x: number; y: number; width: number; height: number },
  text: string,
): void {
  const line = text.replace(/\s+/g, ' ').trim();
  const room = Math.max(1, box.width - TEXT_PADDING * 2);
  let size = Math.min(MAX_TEXT_SIZE, box.height * 0.7);
  const width = font.widthOfTextAtSize(line, size);
  if (width > room) size = (size * room) / width;
  const height = font.heightAtSize(size, { descender: false });
  page.drawText(line, {
    x: box.x + TEXT_PADDING,
    y: box.y + (box.height - height) / 2,
    size,
    font,
    color: INK,
  });
}

const MIN_TEXT_SIZE = 4;
const LINE_SPACING = 1.2;

/**
 * Multi-line text, wrapped at word boundaries and shrunk until every line fits
 * the box. Lines run top-down from the box's top edge.
 */
function drawLines(
  page: PDFPage,
  font: PDFFont,
  box: { x: number; y: number; width: number; height: number },
  text: string,
): void {
  const room = Math.max(1, box.width - TEXT_PADDING * 2);
  let size = MAX_TEXT_SIZE;
  let lines = wrapText(font, text, size, room);
  while (size > MIN_TEXT_SIZE && lines.length * size * LINE_SPACING > box.height - TEXT_PADDING) {
    size -= 0.5;
    lines = wrapText(font, text, size, room);
  }
  const lineHeight = size * LINE_SPACING;
  let y = box.y + box.height - TEXT_PADDING - font.heightAtSize(size, { descender: false });
  for (const line of lines) {
    if (y < box.y) break;
    page.drawText(line, { x: box.x + TEXT_PADDING, y, size, font, color: INK });
    y -= lineHeight;
  }
}

export function wrapText(font: PDFFont, text: string, size: number, room: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/[ \t]+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > room) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** A tick drawn as two strokes, since the standard fonts have no check mark. */
function drawCheck(page: PDFPage, box: { x: number; y: number; width: number; height: number }) {
  const s = Math.min(box.width, box.height);
  const x = box.x + (box.width - s) / 2;
  const y = box.y + (box.height - s) / 2;
  const thickness = Math.max(1, s * 0.12);
  page.drawLine({
    start: { x: x + s * 0.18, y: y + s * 0.52 },
    end: { x: x + s * 0.42, y: y + s * 0.25 },
    thickness,
    color: INK,
  });
  page.drawLine({
    start: { x: x + s * 0.42, y: y + s * 0.25 },
    end: { x: x + s * 0.84, y: y + s * 0.8 },
    thickness,
    color: INK,
  });
}

const OUTLINE = rgb(0.1, 0.4, 0.9);
const MARK = rgb(0.75, 0.1, 0.1);

/** FR-03-028: where the field was placed, to compare with what prints inside it. */
function drawOutline(
  page: PDFPage,
  box: { x: number; y: number; width: number; height: number },
): void {
  page.drawRectangle({
    ...box,
    borderColor: OUTLINE,
    borderWidth: 0.75,
    borderDashArray: [2, 2],
    opacity: 0,
    borderOpacity: 0.9,
  });
}

/** BR-03-14: «Vista previa: sin validez», centred along the top of the page as displayed. */
function drawMark(
  page: PDFPage,
  font: PDFFont,
  matrix: { displayHeight: number; displayWidth: number },
  text: string,
): void {
  const size = 9;
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, {
    x: (matrix.displayWidth - width) / 2,
    y: matrix.displayHeight - size - 6,
    size,
    font,
    color: MARK,
  });
}

/**
 * Per page, the matrix from bottom-up display space to PDF user space: the
 * inverse of pdf.js's scale-1 viewport (which the stored positions come from),
 * after flipping its y axis.
 */
async function displayToPdfMatrices(
  bytes: Uint8Array,
): Promise<{ m: Matrix; displayHeight: number; displayWidth: number }[]> {
  const opened = await openWithPdfJs(bytes);
  try {
    const result: { m: Matrix; displayHeight: number; displayWidth: number }[] = [];
    for (let n = 1; n <= opened.pdf.numPages; n++) {
      const viewport = (await opened.pdf.getPage(n)).getViewport({ scale: 1 });
      const flip: Matrix = [1, 0, 0, -1, 0, viewport.height];
      result.push({
        m: invert(multiply(viewport.transform as Matrix, flip)),
        displayHeight: viewport.height,
        displayWidth: viewport.width,
      });
    }
    return result;
  } finally {
    await opened.close();
  }
}

/** a then b, in PDF's row-vector convention. */
function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

function invert(m: Matrix): Matrix {
  const det = m[0] * m[3] - m[1] * m[2];
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
}
