import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { EditorBar, type EditorBarStep } from './editor-bar';

const steps: EditorBarStep[] = [
  { id: 'documentos', label: 'stepper.documents', summary: '2 documentos' },
  { id: 'destinatarios', label: 'stepper.recipients', summary: '1 destinatario' },
  { id: 'campos', label: 'stepper.fields', summary: null },
  { id: 'revisar', label: 'stepper.review' },
];

function render(inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(EditorBar);
  const set = {
    closeTo: '/',
    name: 'Contrato',
    nameLabel: 'editor.titleLabel',
    steps,
    current: 'destinatarios',
    stepsLabel: 'editor.steps',
    ...inputs,
  };
  for (const [k, v] of Object.entries(set)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s);
  /** Like q, but the element must be there. */
  const get = <T extends HTMLElement>(s: string): T => {
    const found = el.querySelector<T>(s);
    if (!found) throw new Error(`No ${s}`);
    return found;
  };
  return { fixture, el, q, get };
}

describe('EditorBar', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  it('says where you are and lists every step with what it holds (FR-03-020)', () => {
    const { q, el } = render();
    expect(q('[data-step-menu]')?.textContent).toContain('Paso 2 de 4');
    expect(q('[data-step-menu]')?.textContent).toContain('Destinatarios');
    const items = [...el.querySelectorAll<HTMLElement>('[data-step]')];
    expect(items.map((i) => i.dataset['step'])).toEqual([
      'documentos',
      'destinatarios',
      'campos',
      'revisar',
    ]);
    expect(items[0].textContent).toContain('2 documentos');
    expect(items[1].getAttribute('aria-current')).toBe('step');
    expect(q('[data-delete-draft]')).toBeNull();
  });

  it('Continuar and back move one step; back is off on the first', () => {
    const { fixture, get } = render();
    const went: string[] = [];
    fixture.componentInstance.go.subscribe((s) => went.push(s));
    get<HTMLButtonElement>('[data-step-next]').click();
    get<HTMLButtonElement>('[data-step-back]').click();
    expect(went).toEqual(['campos', 'documentos']);

    fixture.componentRef.setInput('current', 'documentos');
    fixture.detectChanges();
    expect(get<HTMLButtonElement>('[data-step-back]').disabled).toBe(true);
  });

  it('the last step shows its own action, or none', () => {
    const none = render({ current: 'revisar' });
    expect(none.q('[data-step-next]')).toBeNull();
    expect(none.q('[data-step-finish]')).toBeNull();

    const listo = render({ current: 'revisar', finishLabel: 'action.done' });
    let finished = 0;
    listo.fixture.componentInstance.finish.subscribe(() => finished++);
    listo.get<HTMLButtonElement>('[data-step-finish]').click();
    expect(finished).toBe(1);
  });

  it('renames on change and offers Eliminar borrador when asked (FR-03-057)', () => {
    const { fixture, get } = render({ removeLabel: 'action.deleteDraft' });
    const names: string[] = [];
    let removed = 0;
    fixture.componentInstance.rename.subscribe((n) => names.push(n));
    fixture.componentInstance.remove.subscribe(() => removed++);
    const input = get<HTMLInputElement>('[data-editor-name]');
    input.value = 'Contrato firmado';
    input.dispatchEvent(new Event('change'));
    get<HTMLButtonElement>('[data-delete-draft]').click();
    expect(names).toEqual(['Contrato firmado']);
    expect(removed).toBe(1);
  });
});
