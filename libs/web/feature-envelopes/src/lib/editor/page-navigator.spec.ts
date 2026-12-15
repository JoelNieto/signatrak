import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { EditorField } from './field-editor-state';
import { PageImage } from './page-image';
import { flattenPages } from './page-navigation';
import { PageNavigator } from './page-navigator';

// The real page image loads from the backend; the rail only needs its slot.
@Component({ selector: 'st-page-image', template: '' })
class StubPageImage {
  readonly documentId = input.required<string>();
  readonly page = input.required<number>();
}

const LETTER = { width: 612, height: 792 };
const pages = flattenPages([
  { id: 'd1', name: 'Contrato.pdf', pages: [LETTER, LETTER] },
  { id: 'd2', name: 'Anexo.pdf', pages: [LETTER] },
]);
const field = (page: number, recipientId: string): EditorField =>
  ({
    key: `${recipientId}-${page}`,
    id: null,
    documentId: 'd1',
    recipientId,
    type: 'signature',
    page,
    x: 61.2,
    y: 79.2,
    width: 122.4,
    height: 39.6,
    required: true,
  }) as EditorField;

function render(current = 0, layout: 'rail' | 'grid' = 'rail', list = pages) {
  TestBed.overrideComponent(PageNavigator, {
    remove: { imports: [PageImage] },
    add: { imports: [StubPageImage] },
  });
  const fixture = TestBed.createComponent(PageNavigator);
  fixture.componentRef.setInput('pages', list);
  fixture.componentRef.setInput('layout', layout);
  fixture.componentRef.setInput('fields', [field(2, 'ana'), field(2, 'beto')]);
  fixture.componentRef.setInput(
    'colours',
    new Map([
      ['ana', 'blue'],
      ['beto', 'green'],
    ]),
  );
  fixture.componentRef.setInput('current', current);
  fixture.detectChanges();
  return fixture;
}

describe('PageNavigator', () => {
  it('lists every page under its document, with the current one marked', () => {
    const el: HTMLElement = render(1).nativeElement;
    expect([...el.querySelectorAll('h3')].map((h) => h.textContent?.trim())).toEqual([
      'Contrato.pdf',
      'Anexo.pdf',
    ]);
    const thumbs = el.querySelectorAll<HTMLButtonElement>('[data-thumb]');
    expect(thumbs).toHaveLength(3);
    expect(thumbs[1].getAttribute('aria-current')).toBe('page');
    expect(thumbs[0].getAttribute('aria-current')).toBeNull();
  });

  it("draws a page's fields where they sit and names them in the label", () => {
    const el: HTMLElement = render().nativeElement;
    const [first, second] = el.querySelectorAll<HTMLButtonElement>('[data-thumb]');
    expect(first.querySelectorAll('[aria-hidden=true].absolute')).toHaveLength(0);
    const marks = second.querySelectorAll<HTMLElement>('[aria-hidden=true].absolute');
    expect(marks).toHaveLength(2);
    expect(marks[0].style.left).toBe('10%');
    expect(marks[0].style.top).toBe('10%');
    expect(second.getAttribute('aria-label')).toContain('Contrato.pdf');
    expect(second.getAttribute('aria-label')).toContain('2 campos');
  });

  it('choosing a page reports its index across documents', () => {
    const fixture = render();
    const picked: number[] = [];
    fixture.componentInstance.pick.subscribe((i) => picked.push(i));
    fixture.nativeElement.querySelectorAll('[data-thumb]')[2].click();
    expect(picked).toEqual([2]);
  });

  it('as the review grid, names even a single document and marks no page current', () => {
    const one = flattenPages([{ id: 'd1', name: 'Contrato.pdf', pages: [LETTER, LETTER] }]);
    const el: HTMLElement = render(-1, 'grid', one).nativeElement;
    expect(el.querySelector('h3')?.textContent?.trim()).toBe('Contrato.pdf');
    expect(el.querySelectorAll('[aria-current]')).toHaveLength(0);
  });
});
