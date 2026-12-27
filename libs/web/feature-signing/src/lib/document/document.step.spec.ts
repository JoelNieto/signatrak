import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_FIELD_STYLE, fieldColourCss } from '@signatrak/shared/domain';
import { SigningApi, type SignerEnvelope, type SignerField } from '../signing-api';
import { DocumentStep } from './document.step';

const BASE = '/v1/signing/tok.1.sig';

const field = (over: Partial<SignerField> & Pick<SignerField, 'id' | 'type'>): SignerField => ({
  documentId: 'd1',
  page: 1,
  x: 60,
  y: 600,
  width: 165,
  height: 40,
  required: true,
  label: null,
  placeholder: null,
  maxLength: null,
  options: null,
  value: null,
  filled: false,
  adoptedSignatureId: null,
  ...over,
});

const FIELDS = [
  field({ id: 'f-text', type: 'text', y: 100, label: 'Cédula', maxLength: 20 }),
  field({ id: 'f-check', type: 'checkbox', y: 200, width: 16, height: 16 }),
  field({ id: 'f-sign', type: 'signature', y: 500 }),
  field({ id: 'f-name', type: 'name', y: 560, required: false }),
];

const ENVELOPE: SignerEnvelope = {
  title: 'Contrato de arrendamiento',
  message: 'Por favor firme antes del viernes.',
  senderName: 'Ana Pérez',
  organizationName: 'Notaría Uno',
  signer: { name: 'Juan Ríos', email: 'juan@correo.com', defaultInitials: 'JR' },
  consented: true,
  documents: [{ id: 'd1', name: 'Contrato', order: 1, pages: [{ width: 612, height: 792 }] }],
  fields: FIELDS,
  senderValues: [
    {
      documentId: 'd1',
      page: 1,
      x: 50,
      y: 100,
      width: 200,
      height: 20,
      label: 'Salario',
      text: '1,200.00',
      multiline: false,
    },
  ],
  signatures: { signature: null, initials: null },
  progress: {
    order: ['f-text', 'f-check', 'f-sign'],
    total: 3,
    completed: 0,
    next: 'f-text',
    canFinish: false,
  },
  preview: { name: 'Juan Ríos', dateSigned: '13/12/2026' },
};

describe('DocumentStep (FR-04-021..044)', () => {
  let fixture: ComponentFixture<DocumentStep>;
  let http: HttpTestingController;
  let emitted: SignerEnvelope[];

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => root().textContent ?? '';
  const fieldButton = (id: string) => {
    const el = root().querySelector<HTMLButtonElement>(`#field-${id}`);
    if (!el) throw new Error(`No field ${id}`);
    return el;
  };
  const buttonWith = (label: string) => {
    const el = [...root().querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    if (!el) throw new Error(`No button ${label}`);
    return el;
  };
  const settle = async () => {
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
  };

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
  });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), SigningApi],
    });
    TestBed.inject(SigningApi).use('tok.1.sig');
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DocumentStep);
    fixture.componentRef.setInput('envelope', ENVELOPE);
    emitted = [];
    fixture.componentInstance.envelopeChange.subscribe((e) => {
      emitted.push(e);
      fixture.componentRef.setInput('envelope', e);
    });
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it("FR-04-021/022: shows the sender's message, the pages and only the signer's own fields", () => {
    expect(text()).toContain('Mensaje de Ana Pérez');
    expect(text()).toContain('Por favor firme antes del viernes.');
    const img = root().querySelector('img');
    expect(img?.getAttribute('src')).toBe(`${BASE}/documents/d1/pages/1`);
    expect(img?.getAttribute('alt')).toBe('Contrato, página 1 de 1');
    expect(root().querySelectorAll('[id^="field-"]')).toHaveLength(3);
    // FR-04-034: Nombre is a preview, not a control.
    expect(text()).toContain('Juan Ríos');
  });

  it('AC-05-15 / FR-05-056: sender values are printed text marked as the sender’s, not fields', () => {
    const value = root().querySelector('[data-sender-value]') as HTMLElement;
    expect(value.textContent).toContain('1,200.00');
    expect(value.getAttribute('title')).toBe('Completado por el remitente: Salario');
    expect(value.closest('button')).toBeNull();
    // The guide counts only the signer's own fields.
    expect(text()).toContain('Campo 1 de 3');
  });

  it('FR-04-025, AC-04-17: finished signers’ fields show as printed, marked, and are not fields', () => {
    const box = { documentId: 'd1', page: 1, x: 300, width: 165, height: 40, signerName: 'Ana' };
    fixture.componentRef.setInput('envelope', {
      ...ENVELOPE,
      completedFields: [
        { ...box, y: 100, kind: 'text', text: 'Gerente', imageUrl: null },
        { ...box, y: 200, kind: 'check', text: null, imageUrl: null },
        { ...box, y: 300, kind: 'image', text: null, imageUrl: 'https://storage.test/a.png' },
      ],
    } satisfies SignerEnvelope);
    fixture.detectChanges();
    const shown = [...root().querySelectorAll<HTMLElement>('[data-completed-field]')];
    expect(shown).toHaveLength(3);
    expect(shown[0].textContent).toContain('Gerente');
    expect(shown[0].getAttribute('title')).toBe('Completado por Ana');
    expect(shown[1].textContent).toContain('✓');
    expect(shown[2].querySelector('img')?.getAttribute('src')).toBe('https://storage.test/a.png');
    expect(shown.some((el) => el.closest('button'))).toBe(false);
    expect(root().querySelectorAll('[id^="field-"]')).toHaveLength(3);
    expect(text()).toContain('Campo 1 de 3');
  });

  it('FR-09-021, FR-09-022: values show in their style and prompts keep the app’s look', () => {
    const style = { ...DEFAULT_FIELD_STYLE, colour: 'blue' as const, bold: true, size: 14 };
    const [cedula, check, , name] = FIELDS;
    const styled = (value: string | null) => {
      fixture.componentRef.setInput('envelope', {
        ...ENVELOPE,
        fields: [
          { ...cedula, value, style },
          { ...check, value: 'true', style: { ...DEFAULT_FIELD_STYLE, colour: 'red' } },
          { ...name, style },
        ],
        senderValues: ENVELOPE.senderValues?.map((v) => ({ ...v, style })),
      } satisfies SignerEnvelope);
      fixture.detectChanges();
      return [...root().querySelectorAll<HTMLElement>('st-field-text')];
    };
    const shown = styled('8-123-456');
    expect(shown.map((el) => el.textContent?.trim())).toEqual([
      '1,200.00',
      '8-123-456',
      'Juan Ríos',
    ]);
    for (const el of shown) {
      expect(el.style.color).toBe(fieldColourCss('blue'));
      expect(el.style.fontWeight).toBe('700');
    }
    expect(fieldButton('f-check').querySelector('span')?.style.color).toBe(fieldColourCss('red'));
    styled(null);
    expect(fieldButton('f-text').querySelector('st-field-text')).toBeNull();
  });

  it('FR-04-024: each document links to its original PDF', () => {
    const link = root().querySelector<HTMLAnchorElement>('a[href$="/original"]');
    expect(link?.getAttribute('href')).toBe(`${BASE}/documents/d1/original`);
    expect(link?.getAttribute('aria-label')).toBe('Descargar «Contrato» en PDF');
  });

  it('FR-04-023, AC-04-06: the guide counts fields and "Finalizar firma" waits for required ones', () => {
    expect(text()).toContain('Campo 1 de 3');
    expect(buttonWith('Finalizar firma').disabled).toBe(true);
    buttonWith('Siguiente').click();
    expect(document.activeElement).toBe(fieldButton('f-text'));
    expect(fieldButton('f-text').getAttribute('aria-label')).toBe('Cédula: pendiente');
  });

  it('FR-04-034/035: a Casilla toggles and is saved at once', async () => {
    fieldButton('f-check').click();
    const req = http.expectOne(`${BASE}/fields/f-check`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ value: 'true' });
    req.flush({
      field: { ...FIELDS[1], value: 'true', filled: true },
      progress: { ...ENVELOPE.progress, completed: 1 },
    });
    await settle();
    expect(fieldButton('f-check').getAttribute('aria-pressed')).toBe('true');
    expect(emitted.at(-1)?.progress.completed).toBe(1);
  });

  it('AC-09-11: an answer that does not fit keeps the dialog open and says why', async () => {
    fieldButton('f-text').click();
    fixture.detectChanges();
    const input = root().querySelector<HTMLInputElement>('input[name=value]');
    if (!input) throw new Error('no text input');
    input.value = 'Una respuesta demasiado larga';
    input.closest('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    http
      .expectOne(`${BASE}/fields/f-text`)
      .flush(
        { reason: 'textDoesNotFit', params: {} },
        { status: 422, statusText: 'Unprocessable Entity' },
      );
    await settle();
    expect(root().querySelector('[data-text-error]')?.textContent?.trim()).toBe(
      'Su respuesta no cabe en el espacio del documento. Escríbala más corta.',
    );
    expect(input.value).toBe('Una respuesta demasiado larga');
  });

  it('FR-04-034, AC-04-16: a Lista opens its options and saves the one picked', async () => {
    const lista = field({
      id: 'f-list',
      type: 'dropdown',
      y: 300,
      label: 'Jornada',
      options: ['Tiempo completo', 'Medio tiempo'],
    });
    fixture.componentRef.setInput('envelope', { ...ENVELOPE, fields: [...FIELDS, lista] });
    fixture.detectChanges();
    expect(fieldButton('f-list').textContent?.trim()).toBe('Elegir');
    expect(fieldButton('f-list').getAttribute('aria-label')).toContain('Jornada');

    fieldButton('f-list').click();
    fixture.detectChanges();
    const options = [...root().querySelectorAll<HTMLInputElement>('[data-choice-options] input')];
    expect(options.map((o) => o.value)).toEqual(['Tiempo completo', 'Medio tiempo']);
    expect(root().querySelector('[data-choice-options] legend')?.textContent?.trim()).toBe(
      'Jornada',
    );
    options[1].checked = true;
    options[1].closest('form')?.dispatchEvent(new Event('submit', { cancelable: true }));

    const req = http.expectOne(`${BASE}/fields/f-list`);
    expect(req.request.body).toEqual({ value: 'Medio tiempo' });
    req.flush({
      field: { ...lista, value: 'Medio tiempo', filled: true },
      progress: { ...ENVELOPE.progress, completed: 1 },
    });
    await settle();
    expect(fieldButton('f-list').textContent?.trim()).toBe('Medio tiempo');
  });

  it('FR-04-030: the first Firma opens "Adoptar firma"; FR-04-032: later ones sign with one tap', async () => {
    fieldButton('f-sign').click();
    fixture.detectChanges();
    expect(text()).toContain('Adoptar firma');
    expect(text()).toContain('Adoptar y firmar');
    http.expectNone(`${BASE}/fields/f-sign`);

    // With a signature already adopted, a tap signs directly.
    fixture.componentRef.setInput('envelope', {
      ...ENVELOPE,
      signatures: {
        signature: {
          id: 's1',
          kind: 'signature',
          method: 'type',
          font: 'caveat',
          typedText: 'Juan Ríos',
          imageUrl: 'https://s3.test/s1.png',
        },
        initials: null,
      },
    });
    fixture.detectChanges();
    fieldButton('f-sign').click();
    const req = http.expectOne(`${BASE}/fields/f-sign`);
    expect(req.request.body).toEqual({});
    req.flush({
      field: { ...FIELDS[2], filled: true, adoptedSignatureId: 's1' },
      progress: { ...ENVELOPE.progress, completed: 1 },
    });
    await settle();
    expect(fieldButton('f-sign').querySelector('img')?.getAttribute('src')).toBe(
      'https://s3.test/s1.png',
    );
  });

  it('FR-04-033: a member signing from the app is offered their saved signature', async () => {
    fixture.componentRef.setInput('envelope', {
      ...ENVELOPE,
      savedSignatures: { signature: { imageUrl: 'https://s3.test/guardada.png' }, initials: null },
    } satisfies SignerEnvelope);
    fixture.detectChanges();
    fieldButton('f-sign').click();
    fixture.detectChanges();
    expect(root().querySelector('[data-saved-signature] img')?.getAttribute('src')).toBe(
      'https://s3.test/guardada.png',
    );
    expect(root().querySelector('st-signature-pad')).toBeNull();

    buttonWith('Usar y firmar').click();
    const adopt = http.expectOne(`${BASE}/signatures/signature/saved`);
    expect(adopt.request.method).toBe('POST');
    adopt.flush({
      id: 's9',
      kind: 'signature',
      method: 'draw',
      font: null,
      typedText: null,
      imageUrl: 'https://s3.test/s9.png',
    });
    await settle();
    http.expectOne(`${BASE}/fields/f-sign`).flush({
      field: { ...FIELDS[2], filled: true, adoptedSignatureId: 's9' },
      progress: { ...ENVELOPE.progress, completed: 1 },
    });
    await settle();
    expect(emitted.at(-1)?.signatures.signature?.id).toBe('s9');
  });

  it('FR-04-033: "Usar otra" opens the pad, and so does a saved one that is gone', async () => {
    fixture.componentRef.setInput('envelope', {
      ...ENVELOPE,
      savedSignatures: { signature: { imageUrl: 'https://s3.test/guardada.png' }, initials: null },
    } satisfies SignerEnvelope);
    fixture.detectChanges();
    fieldButton('f-sign').click();
    fixture.detectChanges();
    buttonWith('Usar y firmar').click();
    http
      .expectOne(`${BASE}/signatures/signature/saved`)
      .flush({}, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(root().querySelector('st-signature-pad')).not.toBeNull();
    expect(text()).toContain('Ya no está guardada.');

    buttonWith('Volver').click();
    fixture.detectChanges();
    fieldButton('f-sign').click();
    fixture.detectChanges();
    buttonWith('Usar otra').click();
    fixture.detectChanges();
    expect(root().querySelector('st-signature-pad')).not.toBeNull();
    expect(buttonWith('Adoptar y firmar')).toBeTruthy();
  });

  it('a signer verified by email can forget the remembered signature and choose to keep a new one', async () => {
    fixture.componentRef.setInput('envelope', {
      ...ENVELOPE,
      savedSignatures: { signature: { imageUrl: 'https://s3.test/guardada.png' }, initials: null },
      canRemember: true,
    } satisfies SignerEnvelope);
    fixture.detectChanges();
    fieldButton('f-sign').click();
    fixture.detectChanges();
    buttonWith('Olvidar').click();
    const req = http.expectOne(`${BASE}/signatures/signature/saved`);
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(emitted.at(-1)?.savedSignatures?.signature).toBeNull();
    expect(root().querySelector('st-signature-pad')).not.toBeNull();
    expect(root().querySelector<HTMLInputElement>('[data-remember]')?.checked).toBe(true);
    expect(text()).toContain('Recordar para la próxima vez');
  });

  it('no "Recordar" when the signer did not verify by email', () => {
    fieldButton('f-sign').click();
    fixture.detectChanges();
    expect(root().querySelector('st-signature-pad')).not.toBeNull();
    expect(root().querySelector('[data-remember]')).toBeNull();
  });

  it('FR-04-036: tapping a signed field asks before clearing it', async () => {
    fixture.componentRef.setInput('envelope', {
      ...ENVELOPE,
      fields: FIELDS.map((f) => (f.id === 'f-sign' ? { ...f, filled: true } : f)),
    });
    fixture.detectChanges();
    fieldButton('f-sign').click();
    fixture.detectChanges();
    expect(text()).toContain('¿Borrar lo que completó en este campo?');
    buttonWith('Borrar').click();
    const req = http.expectOne(`${BASE}/fields/f-sign`);
    expect(req.request.method).toBe('DELETE');
    req.flush({ field: { ...FIELDS[2] }, progress: ENVELOPE.progress });
    await settle();
  });

  it('FR-04-040: "Finalizar firma" finishes when everything required is done', async () => {
    fixture.componentRef.setInput('envelope', {
      ...ENVELOPE,
      progress: { ...ENVELOPE.progress, completed: 3, next: null, canFinish: true },
    });
    fixture.detectChanges();
    expect(text()).toContain('Completó todos los campos.');
    const results: unknown[] = [];
    fixture.componentInstance.finished.subscribe((r) => results.push(r));
    buttonWith('Finalizar firma').click();
    http.expectOne(`${BASE}/finish`).flush({ envelopeCompleted: false, sealed: false });
    await settle();
    expect(results).toEqual([{ envelopeCompleted: false, sealed: false }]);
  });

  it('BR-04-13, AC-04-12: a link replaced mid-ceremony hands the refusal to the page', async () => {
    const failures: unknown[] = [];
    fixture.componentInstance.failed.subscribe((e) => failures.push(e));
    fieldButton('f-check').click();
    http
      .expectOne(`${BASE}/fields/f-check`)
      .flush({ reason: 'link.replaced', params: {} }, { status: 410, statusText: 'Gone' });
    await settle();
    expect(failures).toHaveLength(1);
  });

  it('FR-04-043, BR-04-10: declining needs a 5–500 character reason', async () => {
    buttonWith('Rechazar').click();
    fixture.detectChanges();
    expect(text()).toContain('¿Rechazar este sobre? Nadie podrá firmarlo después.');
    const textarea = root().querySelector('textarea');
    if (!textarea) throw new Error('No reason box');
    textarea.value = 'no';
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(buttonWith('Rechazar sobre').disabled).toBe(true);

    textarea.value = 'El monto es incorrecto';
    textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const declined: unknown[] = [];
    fixture.componentInstance.declined.subscribe(() => declined.push(true));
    buttonWith('Rechazar sobre').click();
    const req = http.expectOne(`${BASE}/decline`);
    expect(req.request.body).toEqual({ reason: 'El monto es incorrecto' });
    req.flush({ declined: true });
    await settle();
    expect(declined).toHaveLength(1);
  });
});
