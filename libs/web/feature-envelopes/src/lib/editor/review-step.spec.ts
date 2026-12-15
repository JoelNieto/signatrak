import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlClient, provideDataAccess } from '@signatrak/web/data-access';
import { ReviewStep } from './review-step';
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

describe('ReviewStep — Datos del sobre (FR-05-054)', () => {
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

  function render() {
    const fixture = TestBed.createComponent(ReviewStep);
    fixture.componentRef.setInput('envelope', draft);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists each value once, with its label and pages, editable in place', async () => {
    request.mockResolvedValue({ setSenderFieldValues: [] });
    const { fixture, el } = render();
    const section = el.querySelector('[data-review-sender-values]') as HTMLElement;
    const labels = [...section.querySelectorAll('label')].map((l) => l.textContent?.trim());
    expect(labels).toEqual(['Puesto *', 'Salario', 'Fecha de inicio *']);
    expect(section.textContent).toContain('Páginas 1 y 3');
    expect(section.querySelector<HTMLInputElement>('#dato-salario')?.value).toBe('1200.00');

    const date = section.querySelector<HTMLInputElement>(
      '#dato-fecha-de-inicio',
    ) as HTMLInputElement;
    date.value = '2027-01-15';
    date.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await vi.waitFor(() =>
      expect(request).toHaveBeenCalledWith(expect.anything(), {
        envelopeId: 'e1',
        values: [{ key: 'fecha-de-inicio', value: '2027-01-15' }],
      }),
    );
  });

  it('AC-05-14: an empty required value blocks sending and links to its input', () => {
    const { el } = render();
    const issues = el.querySelector('[role="alert"]') as HTMLElement;
    expect(issues.textContent).toContain('Completa "Fecha de inicio" antes de enviar.');
    const send = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Enviar'));
    expect(send?.disabled).toBe(true);

    el.querySelector<HTMLButtonElement>('[data-fix-value="fecha-de-inicio"]')?.click();
    expect(document.activeElement?.id).toBe('dato-fecha-de-inicio');
  });
});
