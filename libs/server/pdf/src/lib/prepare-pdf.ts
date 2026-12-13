import { createHash } from 'node:crypto';
import { EncryptedPDFError, PDFDocument, PDFName, PDFSignature } from 'pdf-lib';
import { LIMITS } from '@signatrak/shared/domain';
import { isPdfJsParseError, openWithPdfJs } from './pdfjs';

/** Why an upload was refused. Maps to i18n keys under `upload.*`. */
export type PdfProblem = 'empty' | 'tooLarge' | 'notPdf' | 'encrypted' | 'corrupt' | 'tooManyPages';

export class PdfRejected extends Error {
  constructor(readonly problem: PdfProblem) {
    super(`PDF rejected: ${problem}`);
  }
}

export interface PageSize {
  /** PDF points, as displayed (crop box, rotation applied). */
  width: number;
  height: number;
}

export interface PreparedPdf {
  /** The bytes to store: the upload, or a copy with its forms flattened (FR-03-005). */
  bytes: Uint8Array;
  pageCount: number;
  pages: PageSize[];
  /** FR-03-004: accepted with a warning; the seal will invalidate them. */
  hasExistingSignatures: boolean;
  formsFlattened: boolean;
  /** SHA-256 hex of the file as uploaded (FR-03-003). */
  originalSha256: string;
  /** SHA-256 hex of `bytes`, what is stored and later sent. */
  contentSha256: string;
}

export interface PdfLimits {
  maxBytes: number;
  maxPages: number;
}

const PDF_NAME_V = PDFName.of('V');

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** BR-03-02: type by content. The header may sit after a little junk, as readers allow. */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString('latin1');
  return head.includes('%PDF-');
}

/**
 * Validates and normalizes an uploaded PDF (FR-03-002..005, BR-03-01/02):
 * size and type by magic bytes, encryption (any, including owner-password
 * only), corrupt files, page count, existing digital signatures; flattens
 * fillable forms; measures every page; hashes before and after.
 */
export async function preparePdf(
  input: Uint8Array,
  limits: PdfLimits = { maxBytes: LIMITS.maxPdfBytes, maxPages: LIMITS.maxPdfPages },
): Promise<PreparedPdf> {
  if (input.byteLength === 0) throw new PdfRejected('empty');
  if (input.byteLength > limits.maxBytes) throw new PdfRejected('tooLarge');
  if (!looksLikePdf(input)) throw new PdfRejected('notPdf');

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(input, { updateMetadata: false, throwOnInvalidObject: false });
  } catch (error) {
    const encrypted = error instanceof EncryptedPDFError || hasEncryptDictionary(input);
    throw new PdfRejected(encrypted ? 'encrypted' : 'corrupt');
  }
  if (doc.isEncrypted) throw new PdfRejected('encrypted');

  // pdf.js is stricter than pdf-lib about broken files and is what renders the pages,
  // so its view of each page is the one fields are placed on (FR-03-025).
  const pages = await measurePages(input, limits.maxPages);

  const form = doc.getForm();
  const formFields = form.getFields();
  const hasExistingSignatures = formFields.some(
    (f) => f instanceof PDFSignature && f.acroField.dict.has(PDF_NAME_V),
  );

  let bytes = input;
  let formsFlattened = false;
  const fillable = formFields.filter((f) => !(f instanceof PDFSignature));
  if (fillable.length > 0 && !hasExistingSignatures) {
    // FR-03-005: flatten, so values print as page content and nobody edits them later.
    // Files with signatures are left byte-for-byte as uploaded.
    try {
      form.flatten();
      bytes = await doc.save({ useObjectStreams: false });
      formsFlattened = true;
    } catch {
      bytes = input; // A malformed form is not worth refusing the file over.
    }
  }

  return {
    bytes,
    pageCount: pages.length,
    pages,
    hasExistingSignatures,
    formsFlattened,
    originalSha256: sha256(input),
    contentSha256: bytes === input ? sha256(input) : sha256(bytes),
  };
}

/** Fallback when a parser fails before it can say why: an /Encrypt entry means encrypted. */
function hasEncryptDictionary(bytes: Uint8Array): boolean {
  return Buffer.from(bytes).toString('latin1').includes('/Encrypt');
}

async function measurePages(bytes: Uint8Array, maxPages: number): Promise<PageSize[]> {
  let opened;
  try {
    opened = await openWithPdfJs(bytes);
  } catch (error) {
    if (!isPdfJsParseError(error)) throw error;
    const name = (error as { name?: string }).name;
    throw new PdfRejected(name === 'PasswordException' ? 'encrypted' : 'corrupt');
  }
  const { pdf, close } = opened;
  try {
    if (pdf.numPages === 0) throw new PdfRejected('corrupt');
    if (pdf.numPages > maxPages) throw new PdfRejected('tooManyPages');
    const sizes: PageSize[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      sizes.push({ width: round2(width), height: round2(height) });
      page.cleanup();
    }
    return sizes;
  } catch (error) {
    if (error instanceof PdfRejected) throw error;
    // A page that cannot be parsed is a broken file; anything else is a bug.
    if (isPdfJsParseError(error)) throw new PdfRejected('corrupt');
    throw error;
  } finally {
    await close();
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;
