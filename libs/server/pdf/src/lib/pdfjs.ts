import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';

type PdfJs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjs: Promise<PdfJs> | undefined;

/** pdf.js is ESM-only; Node 22 loads it lazily on first use. */
function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs;
}

let fontsDir: string | undefined;

/**
 * pdf.js's bundled standard fonts, for PDFs that use the base-14 fonts without
 * embedding them. Resolved from the entry script, not with `require.resolve`,
 * which webpack rewrites into a module id in the API bundles.
 */
export function standardFontDataUrl(): string {
  if (!fontsDir) {
    const from = process.argv[1] ?? join(process.cwd(), 'index.js');
    const pkg = createRequire(from).resolve('pdfjs-dist/package.json');
    fontsDir = `${join(dirname(pkg), 'standard_fonts')}/`;
  }
  return fontsDir;
}

/** Errors pdf.js raises for unreadable files (as opposed to bugs or missing setup). */
export function isPdfJsParseError(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name ?? '';
  return /^(InvalidPDFException|PasswordException|UnknownErrorException|ResponseException|FormatError)$/.test(
    name,
  );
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
