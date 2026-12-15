import type { PageSize } from './field-editor-state';

/** One page of the envelope, in reading order across its documents. */
export interface NavPage {
  /** Position across every document, from 0. */
  index: number;
  documentId: string;
  documentName: string;
  /** The page within its document, from 1. */
  page: number;
  /** Pages in its document. */
  pageCount: number;
  size: PageSize;
}

interface NavDocument {
  id: string;
  name: string;
  pages?: readonly PageSize[] | null;
}

/** The documents' pages as one list, so ‹ › and Page Up/Down cross from one document to the next. */
export function flattenPages(documents: readonly NavDocument[]): NavPage[] {
  const pages: NavPage[] = [];
  for (const doc of documents) {
    const sizes = doc.pages ?? [];
    sizes.forEach((size, i) =>
      pages.push({
        index: pages.length,
        documentId: doc.id,
        documentName: doc.name,
        page: i + 1,
        pageCount: sizes.length,
        size,
      }),
    );
  }
  return pages;
}

/**
 * Which page the reader is on: the last one whose top has passed a line a third
 * of the way down the view, so a page counts as current once it fills most of it.
 * `tops` are the pages' offsets inside the scrolling area, in order.
 */
export function currentPageIndex(
  tops: readonly number[],
  scrollTop: number,
  viewportHeight: number,
): number {
  const line = scrollTop + viewportHeight / 3;
  let current = 0;
  tops.forEach((top, i) => {
    if (top <= line) current = i;
  });
  return current;
}

/** The page reached by a step of ‹ › (or a typed number), kept inside the envelope. */
export function clampPageIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(Math.max(Math.round(index), 0), total - 1);
}

/**
 * "Ajustar al ancho": the zoom at which a page fills the space it has. The
 * editor draws a 612-point (Letter) page `basePx` wide at 100%.
 */
export function fitWidthZoom(availablePx: number, basePx: number): number {
  if (availablePx <= 0 || basePx <= 0) return 100;
  return Math.max(25, Math.floor((availablePx / basePx) * 100));
}
