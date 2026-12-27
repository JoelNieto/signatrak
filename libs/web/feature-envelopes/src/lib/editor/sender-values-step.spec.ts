import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlClient, provideDataAccess } from '@signatrak/web/data-access';
import { SenderValuesStep } from './sender-values-step';
import type { Workspace } from './workspace';

const sender = (over: Record<string, unknown>) => ({
  documentId: 'd1',
  page: 1,
  x: 50,
  width: 200,
  height: 20,
  required: true,
  placeholder: null,
  maxLength: null,
  multiline: false,
  minValue: null,
  maxValue: null,
  decimals: null,
  options: null,
  defaultValue: null,
  value: null,
  ...over,
});

/** The draft from AC-05-14: Ana left Fecha de inicio empty. */
const draft = {
  id: 'e1',
  title: 'Contrato laboral',
  subject: null,
  message: null,
  routingEnabled: false,
  expiryDays: 30,
  reminderEnabled: false,
  reminderIntervalDays: 3,
  documents: [{ id: 'd1', name: 'contrato.pdf', order: 1, pageCount: 3, pages: null }],
  recipients: [{ id: 'r1', type: 'signer', name: 'Carlos', routingOrder: 1, colour: 'signer-1' }],
  fields: [{ id: 'f1', documentId: 'd1', recipientId: 'r1', type: 'signature', page: 3 }],
  senderFields: [
    sender({
      id: 's3',
      key: 'puesto',
      label: 'Puesto',
      type: 'text',
      page: 3,
      y: 100,
      value: 'Asistente contable',
    }),
    sender({
      id: 's1',
      key: 'puesto',
      label: 'Puesto',
      type: 'text',
      y: 100,
      value: 'Asistente contable',
    }),
    sender({
      id: 's2',
      key: 'salario',
      label: 'Salario',
      type: 'number',
      decimals: 2,
      required: false,
      y: 140,
      value: '1200.00',
    }),
    sender({ id: 's4', key: 'fecha-de-inicio', label: 'Fecha de inicio', type: 'date', y: 180 }),
  ],
  sendIssues: [
    {
      code: 'senderFieldMissing',
      recipientId: null,
      nombre: null,
      email: null,
      min: null,
      max: null,
      key: 'fecha-de-inicio',
      campo: 'Fecha de inicio',
    },
  ],
} as unknown as Workspace;

describe('SenderValuesStep — Datos del sobre (FR-05-060)', () => {
  const request = vi.fn();

  beforeEach(() => {
    request.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideDataAccess({
          graphqlUrl: '/graphql',
          graphqlWsUrl: 'ws://test/graphql',
          restUrl: 'http://test/v1',
        }),
        { provide: GraphqlClient, useValue: { request } },
      ],
    });
  });

  function render(focusKey: string | null = null) {
    const fixture = TestBed.createComponent(SenderValuesStep);
    fixture.componentRef.setInput('envelope', draft);
    fixture.componentRef.setInput('focusKey', focusKey);
    // In the document before the first render, so the focused input can take focus.
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('AC-05-13: a table row per key, in document order, with its value and pages', () => {
    const { el } = render();
    const rows = [...el.querySelectorAll<HTMLElement>('[data-sender-value]')];
    expect(rows.map((r) => r.querySelector('th')?.textContent?.trim())).toEqual([
      'Puesto *',
      'Salario',
      'Fecha de inicio *',
    ]);
    expect(rows.map((r) => r.querySelector('td:last-child')?.textContent?.trim())).toEqual([
      '1 y 3',
      '1',
      '1',
    ]);
    expect(el.querySelector<HTMLInputElement>('#dato-puesto')?.value).toBe('Asistente contable');
    expect(el.querySelector<HTMLInputElement>('#dato-salario')?.value).toBe('1200.00');
    // Each input keeps its name for screen readers, though the column shows it.
    expect(el.querySelector('label[for="dato-salario"]')?.textContent?.trim()).toBe('Salario');
  });

  it('saves a value on change, and refuses one its rules refuse (BR-05-11)', async () => {
    request.mockResolvedValue({ setSenderFieldValues: [] });
    const { fixture, el } = render();
    const salario = el.querySelector<HTMLInputElement>('#dato-salario') as HTMLInputElement;
    salario.value = 'mil';
    salario.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Escribe un número');
    expect(request).not.toHaveBeenCalled();

    const date = el.querySelector<HTMLInputElement>('#dato-fecha-de-inicio') as HTMLInputElement;
    date.value = '2027-01-15';
    date.dispatchEvent(new Event('change'));
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith(expect.anything(), {
        envelopeId: 'e1',
        values: [{ key: 'fecha-de-inicio', value: '2027-01-15' }],
      }),
    );
  });

  it('AC-05-14: arriving from a blocking issue focuses that value', async () => {
    const { fixture } = render('fecha-de-inicio');
    await fixture.whenStable();
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('dato-fecha-de-inicio'));
  });

  it('AC-09-12: says which value does not fit its box, beside it', () => {
    const { fixture, el } = render();
    expect(el.querySelector('[data-value-problem]')).toBeNull();
    fixture.componentRef.setInput('envelope', {
      ...draft,
      sendIssues: [{ ...draft.sendIssues[0], code: 'senderValueDoesNotFit', key: 'puesto' }],
    });
    fixture.detectChanges();
    expect(
      [...el.querySelectorAll('[data-value-problem]')].map((p) =>
        p.closest('tr')?.getAttribute('data-sender-value'),
      ),
    ).toEqual(['puesto']);
  });

  it('AC-09-14: names the characters a value cannot have', () => {
    const { fixture, el } = render();
    fixture.componentRef.setInput('envelope', {
      ...draft,
      sendIssues: [
        { ...draft.sendIssues[0], code: 'senderValueUnprintable', key: 'puesto', caracteres: '😀' },
      ],
    });
    fixture.detectChanges();
    expect(el.querySelector('[data-value-problem]')?.textContent?.trim()).toBe(
      'El documento no puede mostrar estos caracteres: 😀. Quítalos.',
    );
  });
});
