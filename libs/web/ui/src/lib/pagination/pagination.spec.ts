import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { pageWindow, PaginationComponent } from './pagination';

describe('pageWindow', () => {
  it('shows every page of a short list', () => {
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps the first, the last and the current page with its neighbours, at one length', () => {
    expect(pageWindow(1, 12)).toEqual([1, 2, 3, 4, 5, 'gap', 12]);
    expect(pageWindow(6, 12)).toEqual([1, 'gap', 5, 6, 7, 'gap', 12]);
    expect(pageWindow(12, 12)).toEqual([1, 'gap', 8, 9, 10, 11, 12]);
  });
});

describe('PaginationComponent', () => {
  const render = (page: number, total: number, pageSize = 25) => {
    const fixture = TestBed.createComponent(PaginationComponent);
    fixture.componentRef.setInput('page', page);
    fixture.componentRef.setInput('pageSize', pageSize);
    fixture.componentRef.setInput('total', total);
    const emitted: number[] = [];
    fixture.componentInstance.pageChange.subscribe((p) => emitted.push(p));
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement, emitted };
  };

  it('shows nothing when everything fits on one page', () => {
    expect(render(1, 25).el.querySelector('[data-pagination]')).toBeNull();
  });

  it('shows the range and the pages, and asks for the page chosen', () => {
    const { el, emitted } = render(2, 112);
    expect(el.querySelector('[data-pagination-range]')?.textContent?.trim()).toBe('26–50 de 112');
    const current = el.querySelector('[aria-current="page"]');
    expect(current?.textContent?.trim()).toBe('2');
    expect(current?.getAttribute('aria-label')).toBe('Página 2');

    el.querySelector<HTMLButtonElement>('[data-page-next]')?.click();
    el.querySelector<HTMLButtonElement>('[aria-label="Página 5"]')?.click();
    current?.dispatchEvent(new Event('click'));
    expect(emitted).toEqual([3, 5]);
  });

  it('cannot go before the first page or after the last', () => {
    expect(render(1, 60).el.querySelector<HTMLButtonElement>('[data-page-prev]')?.disabled).toBe(
      true,
    );
    expect(render(3, 60).el.querySelector<HTMLButtonElement>('[data-page-next]')?.disabled).toBe(
      true,
    );
  });
});
