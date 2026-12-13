import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SigningPage } from './signing.page';

const BASE = '/v1/signing/tok.1.sig';

const READY = {
  state: 'ready',
  senderName: 'Ana Pérez',
  organizationName: 'Notaría Uno',
  envelopeTitle: 'Contrato de arrendamiento',
  channel: 'email',
  destination: 'ju•••@correo.com',
  verified: false,
  lockedForSeconds: 0,
};

const ENVELOPE = {
  title: 'Contrato de arrendamiento',
  message: null,
  senderName: 'Ana Pérez',
  organizationName: 'Notaría Uno',
  signer: { name: 'Juan', email: 'juan@correo.com', defaultInitials: 'J' },
  consented: false,
  documents: [],
  fields: [],
  signatures: [],
  progress: { order: [], total: 0, completed: 0, next: null, canFinish: true },
};

/** Lets the page's awaited HttpClient calls settle between flushes. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('SigningPage (FRD-04 entry)', () => {
  let fixture: ComponentFixture<SigningPage>;
  let http: HttpTestingController;

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const el = <T extends Element>(selector: string): T => {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
    if (!found) throw new Error(`No ${selector}`);
    return found;
  };
  const render = async () => {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const buttonWith = (label: string): HTMLButtonElement => {
    const found = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) =>
      b.textContent?.includes(label),
    );
    if (!found) throw new Error(`No button ${label}`);
    return found;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SigningPage);
    fixture.componentRef.setInput('token', 'tok.1.sig');
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('shows the frame and the SignaTrak footer while loading', () => {
    expect(text()).toContain('Firma segura con SignaTrak');
    http.expectOne(BASE).flush(READY);
  });

  it('FR-04-003: an unusable link shows why, with the sender and reason', async () => {
    http.expectOne(BASE).flush({
      state: 'unavailable',
      problem: 'voided',
      params: { remitente: 'Ana Pérez', motivo: 'Datos errados' },
    });
    await render();
    expect(text()).toContain('Ana Pérez anuló este sobre: «Datos errados».');
  });

  it('FR-04-010/011, FR-04-020: welcome → code → consent → document', async () => {
    http.expectOne(BASE).flush(READY);
    await render();
    expect(text()).toContain(
      'Ana Pérez de Notaría Uno le envió «Contrato de arrendamiento» para firmar.',
    );

    buttonWith('Enviar código').click();
    http
      .expectOne(`${BASE}/code`)
      .flush({ channel: 'email', destination: READY.destination, resendInSeconds: 60 });
    await render();

    const input = el<HTMLInputElement>('input[autocomplete="one-time-code"]');
    input.value = '123 456';
    input.dispatchEvent(new Event('input'));
    el<HTMLFormElement>('form').dispatchEvent(new Event('submit'));
    const verify = http.expectOne(`${BASE}/verify`);
    expect(verify.request.body).toEqual({ code: '123456' });
    verify.flush({ verified: true });
    await settle();
    http.expectOne(`${BASE}/envelope`).flush(ENVELOPE);
    await render();
    expect(text()).toContain('Firma electrónica');

    const box = el<HTMLInputElement>('input[type="checkbox"]');
    expect(buttonWith('Continuar').disabled).toBe(true);
    box.click();
    fixture.detectChanges();
    buttonWith('Continuar').click();
    http.expectOne(`${BASE}/consent`).flush({ consented: true });
    await render();
    expect(text()).toContain('Identidad confirmada. Ya puede revisar el documento.');
    expect(document.activeElement?.hasAttribute('data-step-heading')).toBe(true);
  });

  it('BR-04-02: a wrong code says how many tries are left', async () => {
    http.expectOne(BASE).flush(READY);
    await render();
    buttonWith('Enviar código').click();
    http
      .expectOne(`${BASE}/code`)
      .flush({ channel: 'email', destination: READY.destination, resendInSeconds: 60 });
    await render();
    const input = el<HTMLInputElement>('input[autocomplete="one-time-code"]');
    input.value = '000000';
    input.dispatchEvent(new Event('input'));
    el<HTMLFormElement>('form').dispatchEvent(new Event('submit'));
    http
      .expectOne(`${BASE}/verify`)
      .flush(
        { reason: 'codeInvalid', params: { n: 4 } },
        { status: 422, statusText: 'Unprocessable' },
      );
    await render();
    expect(text()).toContain('El código no es correcto. Le quedan 4 intentos.');
  });

  it('a signer with a live session goes straight to the document', async () => {
    http.expectOne(BASE).flush({ ...READY, verified: true });
    await settle();
    http.expectOne(`${BASE}/envelope`).flush({ ...ENVELOPE, consented: true });
    await render();
    expect(text()).toContain('Identidad confirmada');
  });
});
