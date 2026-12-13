import { dirname, join } from 'node:path';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjs: Promise<PdfJs> | undefined;

/** pdf.js is ESM-only; Node 22 loads it lazily on first use. */
function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs;
}

function standardFontDataUrl(): string {
  return `${join(dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts')}/`;
}

export interface OpenedPdf {
  pdf: PDFDocumentProxy;
  /** Frees the document and its worker; always call it. */
  close(): Promise<void>;
}

/** Opens a PDF with pdf.js for measuring and rendering. */
export async function openWithPdfJs(bytes: Uint8Array): Promise<OpenedPdf> {
  const { getDocument } = await loadPdfJs();
  const task = getDocument({
    // pdf.js transfers the buffer it is given; pass a copy so callers keep theirs.
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    standardFontDataUrl: standardFontDataUrl(),
    verbosity: 0,
  });
  try {
    return { pdf: await task.promise, close: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    throw error;
  }
}
