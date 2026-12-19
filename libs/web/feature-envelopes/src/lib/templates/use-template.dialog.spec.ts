import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphqlClient, provideDataAccess } from '@signatrak/web/data-access';
import { UseTemplateDialog } from './use-template.dialog';

const detail = {
  template: {
    id: 't1',
    name: 'Contrato de arriendo',
    roles: [
      {
        id: 'r1',
        key: 'arrendatario',
        name: 'Arrendatario',
        type: 'signer',
        routingOrder: 1,
        verificationMethod: 'email',
        fixedName: null,
        fixedEmail: null,
        fixedPhone: null,
        colour: 'blue',
      },
      {
        id: 'r2',
        key: 'arrendador',
        name: 'Arrendador',
        type: 'signer',
        routingOrder: 2,
        verificationMethod: 'email',
        fixedName: 'Gerencia',
        fixedEmail: 'gerente@inmobiliaria.pa',
        fixedPhone: null,
        colour: 'green',
      },
    ],
    documents: [{ id: 'd1', order: 1 }],
    senderFields: [],
  },
};

const sender = (over: Record<string, unknown>) => ({
  documentId: 'd1',
  page: 1,
  x: 50,
  required: true,
  placeholder: null,
  maxLength: null,
  multiline: false,
  minValue: null,
  maxValue: null,
  decimals: null,
  options: null,
  defaultValue: null,
  ...over,
});

/** A job contract (AC-05-13): Puesto on pages 1 and 3, Salario, Fecha de inicio. */
const contract = {
  template: {
    ...detail.template,
    roles: [detail.template.roles[0]],
    senderFields: [
      sender({ id: 's4', key: 'puesto', label: 'Puesto', type: 'text', page: 3, y: 100 }),
      sender({ id: 's3', key: 'fecha-de-inicio', label: 'Fecha de inicio', type: 'date', y: 180 }),
      sender({
        id: 's2',
        key: 'salario',
        label: 'Salario',
        type: 'number',
        decimals: 2,
        required: false,
        y: 140,
        defaultValue: '900.00',
      }),
      sender({ id: 's1', key: 'puesto', label: 'Puesto', type: 'text', y: 100 }),
    ],
  },
};

describe('UseTemplateDialog', () => {
  const request = vi.fn();

  beforeEach(() => {
    request.mockReset();
    // jsdom has no <dialog> modal support.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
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

  it('AC-05-07, FR-05-031: fixed people arrive filled in; with no sender fields the draft opens on Revisar y enviar', async () => {
    request.mockImplementation(async (_doc: unknown, vars: Record<string, unknown>) =>
      'input' in vars ? { useTemplate: { envelopeId: 'e9', droppedRoles: [] } } : detail,
    );
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(UseTemplateDialog);
    fixture.componentRef.setInput('templateId', 't1');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-role-row]').length).toBe(2);
    });
    const inputs = [...el.querySelectorAll('input')];
    expect(inputs[2].value).toBe('Gerencia');
    expect(inputs[3].value).toBe('gerente@inmobiliaria.pa');

    inputs[0].value = 'Carlos Pérez';
    inputs[0].dispatchEvent(new Event('input'));
    inputs[1].value = 'carlos@correo.pa';
    inputs[1].dispatchEvent(new Event('input'));
    el.querySelector('form')?.dispatchEvent(new Event('submit'));

    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(['/sobres', 'e9', 'editar'], {
        queryParams: { paso: 'revisar' },
        state: { droppedRoles: [] },
      }),
    );
    expect(request).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        id: 't1',
        input: {
          fills: [
            { key: 'arrendatario', name: 'Carlos Pérez', email: 'carlos@correo.pa', phone: null },
            {
              key: 'arrendador',
              name: 'Gerencia',
              email: 'gerente@inmobiliaria.pa',
              phone: null,
            },
          ],
          confirmSignerAndCopy: false,
          fields: [],
        },
      }),
    );
  });

  it('FR-05-053, FR-05-031: asks only for people, and a template with sender fields opens on Datos del sobre', async () => {
    request.mockImplementation(async (_doc: unknown, vars: Record<string, unknown>) =>
      'input' in vars ? { useTemplate: { envelopeId: 'e9', droppedRoles: [] } } : contract,
    );
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(UseTemplateDialog);
    fixture.componentRef.setInput('templateId', 't1');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelectorAll('[data-role-row]').length).toBe(1);
    });
    // FR-05-030: a table, one row per role; no sender values here.
    expect(el.querySelector('[data-roles-table]')).not.toBeNull();
    expect(el.querySelectorAll('input').length).toBe(2);
    expect(el.textContent).not.toContain('Puesto');

    const [name, email] = [...el.querySelectorAll('input')];
    name.value = 'Carlos Pérez';
    name.dispatchEvent(new Event('input'));
    email.value = 'carlos@correo.pa';
    email.dispatchEvent(new Event('input'));
    el.querySelector('form')?.dispatchEvent(new Event('submit'));

    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(['/sobres', 'e9', 'editar'], {
        queryParams: { paso: 'datos' },
        state: { droppedRoles: [] },
      }),
    );
    expect(request.mock.calls[1][1]).toMatchObject({ input: { fields: [] } });
  });
});
