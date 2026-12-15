import { describe, expect, it } from 'vitest';
import { clampPageIndex, currentPageIndex, fitWidthZoom, flattenPages } from './page-navigation';

const LETTER = { width: 612, height: 792 };
const A4 = { width: 595, height: 842 };

describe('page navigation', () => {
  it('lists every page of every document in order, numbered within its document', () => {
    const pages = flattenPages([
      { id: 'd1', name: 'Contrato.pdf', pages: [LETTER, LETTER] },
      { id: 'd2', name: 'Anexo.pdf', pages: [A4] },
      { id: 'd3', name: 'Procesando.pdf', pages: null },
    ]);
    expect(pages.map((p) => [p.index, p.documentName, p.page, p.pageCount])).toEqual([
      [0, 'Contrato.pdf', 1, 2],
      [1, 'Contrato.pdf', 2, 2],
      [2, 'Anexo.pdf', 1, 1],
    ]);
    expect(pages[2].size).toEqual(A4);
  });

  it('the current page is the last one past a third of the view', () => {
    const tops = [0, 1000, 2000];
    expect(currentPageIndex(tops, 0, 900)).toBe(0);
    // Page 2's top is 100 px below the view's top: past the third, so it is current.
    expect(currentPageIndex(tops, 900, 900)).toBe(1);
    expect(currentPageIndex(tops, 500, 900)).toBe(0);
    expect(currentPageIndex(tops, 5000, 900)).toBe(2);
    expect(currentPageIndex([], 0, 900)).toBe(0);
  });

  it('‹ › and typed numbers stay inside the envelope', () => {
    expect(clampPageIndex(-1, 3)).toBe(0);
    expect(clampPageIndex(5, 3)).toBe(2);
    expect(clampPageIndex(1.4, 3)).toBe(1);
    expect(clampPageIndex(2, 0)).toBe(0);
  });

  it('"Ajustar al ancho" fills the space, never below 25%', () => {
    expect(fitWidthZoom(1080, 720)).toBe(150);
    expect(fitWidthZoom(500, 720)).toBe(69);
    expect(fitWidthZoom(100, 720)).toBe(25);
    expect(fitWidthZoom(0, 720)).toBe(100);
  });
});
