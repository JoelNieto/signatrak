import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FIELD_STYLE,
  fieldColourCss,
  type FieldStyle,
  type FieldType,
} from '@signatrak/shared/domain';
import { FieldStylePanel } from './field-style-panel';

function render(type: FieldType, fieldStyle: FieldStyle | null = null) {
  const fixture = TestBed.createComponent(FieldStylePanel);
  fixture.componentRef.setInput('type', type);
  fixture.componentRef.setInput('fieldStyle', fieldStyle);
  fixture.componentRef.setInput('canApplyToAll', true);
  const changes: (Partial<FieldStyle> | null)[] = [];
  fixture.componentInstance.styleChange.subscribe((s) => changes.push(s));
  fixture.detectChanges();
  return { root: fixture.nativeElement as HTMLElement, changes };
}

describe('FieldStylePanel (FR-09-001..009)', () => {
  it.each(['signature', 'initials'] as const)('AC-09-04: %s shows no style group', (type) => {
    expect(render(type).root.querySelector('[data-field-style]')).toBeNull();
  });

  it('a Casilla offers only the colour', () => {
    const { root, changes } = render('checkbox');
    const colour = root.querySelector('[data-style-colour]') as HTMLSelectElement;
    expect([...colour.options].map((o) => o.text.trim())).toEqual([
      'Tinta',
      'Negro',
      'Azul',
      'Rojo',
      'Gris',
    ]);
    expect(root.querySelectorAll('select')).toHaveLength(1);
    expect(root.querySelector('[aria-pressed], [data-style-apply-all]')).toBeNull();
    colour.value = 'red';
    colour.dispatchEvent(new Event('change'));
    expect(changes).toEqual([{ colour: 'red' }]);
  });

  it('shows the current style and sends only what changed', () => {
    const style = { ...DEFAULT_FIELD_STYLE, colour: 'blue' as const, size: 14 };
    const { root, changes } = render('text', style);
    expect(root.querySelector<HTMLSelectElement>('[data-style-colour]')?.value).toBe('blue');
    expect(root.querySelector<HTMLElement>('[data-style-swatch]')?.style.backgroundColor).toBe(
      fieldColourCss('blue'),
    );
    expect(root.querySelector<HTMLSelectElement>('[data-style-size]')?.value).toBe('14');
    root.querySelector<HTMLButtonElement>('[data-style-toggle=bold]')?.click();
    root.querySelector<HTMLButtonElement>('[data-style-align=right]')?.click();
    expect(changes).toEqual([{ bold: true }, { align: 'right' }]);
  });

  it('every icon button has a name and says whether it is on', () => {
    const { root } = render('text', { ...DEFAULT_FIELD_STYLE, italic: true, align: 'center' });
    const buttons = [...root.querySelectorAll('[aria-pressed]')];
    expect(
      buttons.map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')]),
    ).toEqual([
      ['Negrita', 'false'],
      ['Cursiva', 'true'],
      ['Alinear a la izquierda', 'false'],
      ['Centrar', 'true'],
      ['Alinear a la derecha', 'false'],
    ]);
  });

  it('Automático and "Restablecer estilo" go back to the default', () => {
    const { root, changes } = render('text', { ...DEFAULT_FIELD_STYLE, size: 14 });
    const size = root.querySelector('[data-style-size]') as HTMLSelectElement;
    size.value = '';
    size.dispatchEvent(new Event('change'));
    root.querySelector<HTMLButtonElement>('[data-style-reset]')?.click();
    expect(changes).toEqual([{ size: null }, null]);
    expect(render('text').root.querySelector('[data-style-reset]')).toBeNull();
  });
});
