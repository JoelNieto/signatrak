import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlClient, provideDataAccess } from '@signatrak/web/data-access';
import { EnvelopeEditorPage } from './envelope-editor.page';

const puesto = {
  id: 's1',
  key: 'puesto',
  label: 'Puesto',
  type: 'text',
  documentId: 'd1',
  page: 1,
  x: 50,
  y: 100,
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
};

const draft = (senderFields: unknown[]) => ({
  envelope: {
    id: 'e1',
    title: 'Contrato laboral',
    status: 'draft',
    subject: null,
    message: null,
    routingEnabled: false,
    expiryDays: 30,
    reminderEnabled: false,
    reminderIntervalDays: 3,
    documents: [{ id: 'd1', name: 'contrato.pdf', order: 1, pageCount: 1, pages: null }],
    recipients: [],
    fields: [],
    senderFields,
    sendIssues: [],
  },
});

describe('EnvelopeEditorPage — Datos del sobre step (FR-05-060)', () => {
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

  async function render(paso: string) {
    const fixture = TestBed.createComponent(EnvelopeEditorPage);
    fixture.componentRef.setInput('id', 'e1');
    fixture.componentRef.setInput('paso', paso);
    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.textContent).toMatch(/Paso \d de \d/);
    });
    return el;
  }

  it('AC-05-18: with no sender fields the stepper has 4 steps and a link to Datos opens Revisar', async () => {
    request.mockResolvedValue(draft([]));
    const el = await render('datos');
    expect(el.textContent).toContain('Paso 4 de 4');
    expect(el.querySelector('st-sender-values-step')).toBeNull();
    expect(el.querySelector('st-review-step')).not.toBeNull();
  });

  it('AC-05-18: a sender field adds "Datos del sobre" before Revisar y enviar', async () => {
    request.mockResolvedValue(draft([puesto]));
    const el = await render('datos');
    expect(el.textContent).toContain('Paso 4 de 5');
    expect(el.querySelector('st-sender-values-step')).not.toBeNull();
  });
});
