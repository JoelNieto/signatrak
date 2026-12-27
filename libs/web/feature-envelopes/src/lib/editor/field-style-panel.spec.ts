import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FIELD_STYLE, type FieldStyle, type FieldType } from '@signatrak/shared/domain';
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
    expect(root.querySelectorAll('input[type=radio]')).toHaveLength(5);
    expect(root.querySelector('[data-style-bold], select, [data-style-apply-all]')).toBeNull();
    root.querySelector<HTMLInputElement>('input[value=red]')?.click();
    expect(changes).toEqual([{ colour: 'red' }]);
  });

  it('shows the current style and sends only what changed', () => {
    const style = { ...DEFAULT_FIELD_STYLE, colour: 'blue' as const, size: 14 };
    const { root, changes } = render('text', style);
    expect(root.querySelector<HTMLInputElement>('input[value=blue]')?.checked).toBe(true);
    expect(root.querySelector<HTMLSelectElement>('[data-style-size]')?.value).toBe('14');
    root.querySelector<HTMLButtonElement>('[data-style-bold]')?.click();
    expect(changes).toEqual([{ bold: true }]);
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
