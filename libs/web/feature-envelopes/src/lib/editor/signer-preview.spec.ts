import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { EditorModel } from './editor-backend';
import { PageImage } from './page-image';
import { SignerPreview, type PreviewField } from './signer-preview';

@Component({ selector: 'st-page-image', template: '' })
class StubPageImage {
  readonly documentId = input.required<string>();
  readonly page = input.required<number>();
}

const LETTER = { width: 612, height: 792 };
const envelope = {
  id: 'e1',
  documents: [{ id: 'd1', name: 'Contrato.pdf', pageCount: 2, pages: [LETTER, LETTER] }],
  recipients: [
    { id: 'ana', type: 'signer', name: 'Ana Pérez', routingOrder: 1, colour: 'blue' },
    { id: 'beto', type: 'signer', name: 'Beto Ruiz', routingOrder: 2, colour: 'green' },
    { id: 'copia', type: 'cc', name: 'Archivo', routingOrder: 3, colour: null },
  ],
  fields: [],
} as unknown as EditorModel;

const field = (recipientId: string, type: PreviewField['type'], page = 1): PreviewField => ({
  documentId: 'd1',
  recipientId,
  type,
  page,
  x: 0,
  y: 0,
  width: 100,
  height: 30,
  required: true,
  label: null,
  placeholder: null,
  style: null,
});
const fields = [
  field('ana', 'signature', 2),
  field('ana', 'name', 2),
  field('beto', 'initials', 1),
];

function render(initialSigner: string | null = null) {
  TestBed.overrideComponent(SignerPreview, {
    remove: { imports: [PageImage] },
    add: { imports: [StubPageImage] },
  });
  const fixture = TestBed.createComponent(SignerPreview);
  fixture.componentRef.setInput('envelope', envelope);
  fixture.componentRef.setInput('fields', fields);
  fixture.componentRef.setInput('initialSigner', initialSigner);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const texts = () =>
    [...el.querySelectorAll('[data-preview-field]')].map((f) => f.textContent?.trim());
  return { fixture, el, texts };
}

describe('SignerPreview', () => {
  it('shows one signer at a time, with only their fields as the signing page reads them', () => {
    const { el, texts } = render();
    // Only signers can be chosen; Ana comes first.
    expect(
      [...el.querySelectorAll('[role=radiogroup] label')].map((l) => l.textContent?.trim()),
    ).toEqual(['1 Ana Pérez', '2 Beto Ruiz']);
    expect(texts()).toEqual(['Firmar', 'Ana Pérez']);
    expect(el.textContent).toContain('Ana Pérez verá 2 campos en 1 de 2 páginas.');
  });

  it('opens on the signer asked for, and can show only the pages with their fields', () => {
    const { fixture, el, texts } = render('beto');
    expect(texts()).toEqual(['Iniciales']);
    expect(el.querySelectorAll('[data-preview-page]')).toHaveLength(2);
    el.querySelector<HTMLInputElement>('[data-only-theirs]')?.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-preview-page]')).toHaveLength(1);
  });

  it('says when a signer has nothing to sign', () => {
    const { fixture, el } = render('beto');
    fixture.componentRef.setInput('fields', [field('ana', 'signature')]);
    fixture.detectChanges();
    expect(el.textContent).toContain('Beto Ruiz no tiene campos.');
    expect(el.querySelectorAll('[data-preview-field]')).toHaveLength(0);
  });
});
