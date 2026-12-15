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
  senderValues: [],
  // Nothing to fill: "Finalizar firma" is available straight away.
  signatures: [],
  progress: { order: [], total: 0, completed: 0, next: null, canFinish: true },
};

/** FR-07-031 */
const READY_COPY = {
  state: 'ready',
  envelopeTitle: 'Contrato de arrendamiento',
  organizationName: 'Notaría Uno',
  senderName: 'Ana Pérez',
  branding: { colour: null, logoUrl: null },
  sealedOn: '15/12/2026',
  openUntil: '14/01/2027',
  verificationCode: 'ABCD-EFGH-JKMN',
  documents: [{ name: 'Contrato', pageCount: 3 }],
  signers: [{ name: 'Juan', signedOn: '15/12/2026' }],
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

  it('FR-02-030, FR-02-031 / AC-02-11: the header shows the organization logo and colour', async () => {
    http.expectOne(BASE).flush({
      ...READY,
      branding: { colour: '#0B3D91', logoUrl: 'https://storage.test/logo.png' },
    });
    await render();
    const logo = el<HTMLImageElement>('[data-org-logo]');
    expect(logo.src).toBe('https://storage.test/logo.png');
    expect(logo.alt).toBe('Logo de Notaría Uno');
    const header = el<HTMLElement>('[data-ceremony-header]');
    expect(header.style.borderTopColor).toMatch(/#0b3d91|rgb\(11, 61, 145\)/);
    expect(el('img[alt="SignaTrak"]')).toBeTruthy();
  });

  it('FR-02-031: without branding the header keeps the SignaTrak look', async () => {
    http.expectOne(BASE).flush(READY);
    await render();
    expect(fixture.nativeElement.querySelector('[data-org-logo]')).toBeNull();
    expect(el<HTMLElement>('[data-ceremony-header]').style.borderTopColor).toBe('');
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
    expect(text()).toContain('Finalizar firma');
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
    expect(text()).toContain('Finalizar firma');
  });

  const openDocument = async () => {
    http.expectOne(BASE).flush({ ...READY, verified: true });
    await settle();
    http.expectOne(`${BASE}/envelope`).flush({ ...ENVELOPE, consented: true });
    await render();
  };

  it('FR-04-044, AC-04-09: finishing before the others shows sign.doneWaiting', async () => {
    await openDocument();
    expect(text()).toContain('Paso 4 de 5: Firmar');
    buttonWith('Finalizar firma').click();
    http.expectOne(`${BASE}/finish`).flush({ envelopeCompleted: false, sealed: false });
    await render();
    expect(text()).toContain('Listo. Su firma quedó registrada.');
    expect(text()).toContain('Le enviaremos una copia por correo cuando todos firmen.');
    expect(el('main').querySelector('a[href$="/download"]')).toBeNull();
  });

  it('FR-04-044: the last signer is told the document is being sealed', async () => {
    await openDocument();
    buttonWith('Finalizar firma').click();
    http.expectOne(`${BASE}/finish`).flush({ envelopeCompleted: true, sealed: false });
    await settle();
    http.expectOne(`${BASE}/completed-copy`).flush({ state: 'sealing' });
    await render();
    expect(text()).toContain('Estamos sellando el documento');
  });

  it('FR-07-031: once sealed, Listo shows the completed copy with both downloads', async () => {
    await openDocument();
    buttonWith('Finalizar firma').click();
    http.expectOne(`${BASE}/finish`).flush({ envelopeCompleted: true, sealed: true });
    await settle();
    http.expectOne(`${BASE}/completed-copy`).flush(READY_COPY);
    await render();
    expect(text()).toContain('Todos firmaron y el documento está sellado.');
    expect(el<HTMLAnchorElement>('[data-download="documents"]').getAttribute('href')).toBe(
      `${BASE}/completed-copy/documents`,
    );
    expect(el<HTMLAnchorElement>('[data-download="certificate"]').getAttribute('href')).toBe(
      `${BASE}/completed-copy/certificate`,
    );
    expect(text()).toContain('ABCD-EFGH-JKMN');
  });

  it('FR-04-011: an ended session sends the signer back for a new code', async () => {
    await openDocument();
    buttonWith('Finalizar firma').click();
    http
      .expectOne(`${BASE}/finish`)
      .flush({ reason: 'sessionRequired' }, { status: 401, statusText: 'Unauthorized' });
    await render();
    expect(text()).toContain('Su sesión terminó por inactividad.');
    expect(buttonWith('Enviar código')).toBeTruthy();
  });

  it('FR-04-003 "Descargar": a signed and sealed link offers the copy after a new code', async () => {
    http
      .expectOne(BASE)
      .flush({ state: 'unavailable', problem: 'signed', params: { sealed: true } });
    await render();
    expect(text()).toContain('Usted ya firmó este sobre.');
    buttonWith('Enviar código').click();
    http
      .expectOne(`${BASE}/code`)
      .flush({ channel: 'email', destination: READY.destination, resendInSeconds: 60 });
    await render();
    const input = el<HTMLInputElement>('input[autocomplete="one-time-code"]');
    input.value = '123456';
    input.dispatchEvent(new Event('input'));
    el<HTMLFormElement>('form').dispatchEvent(new Event('submit'));
    http.expectOne(`${BASE}/verify`).flush({ verified: true });
    await settle();
    // Past the completed copy's 30 days, the session download remains (FR-06-051).
    http.expectOne(`${BASE}/completed-copy`).flush({ state: 'closed', openUntil: '14/01/2027' });
    await render();
    expect(text()).toContain('Todos firmaron y el documento está sellado.');
    expect(el<HTMLAnchorElement>('a[href$="/download"]').getAttribute('href')).toBe(
      `${BASE}/download`,
    );
  });

  it('a signed link that is not sealed yet offers nothing', async () => {
    http
      .expectOne(BASE)
      .flush({ state: 'unavailable', problem: 'signed', params: { sealed: false } });
    await render();
    expect(text()).toContain('Usted ya firmó este sobre.');
    expect(text()).not.toContain('Enviar código');
  });
});
