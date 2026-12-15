import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CompletedCopyPage } from './completed-copy.page';

const BASE = '/v1/signing/tok.1.sig/completed-copy';

const READY = {
  state: 'ready',
  envelopeTitle: 'Contrato de arrendamiento',
  organizationName: 'Notaría Uno',
  senderName: 'Ana Pérez',
  branding: { colour: null, logoUrl: null },
  sealedOn: '15/12/2026',
  openUntil: '14/01/2027',
  verificationCode: 'ABCD-EFGH-JKMN',
  documents: [
    { name: 'Contrato', pageCount: 3 },
    { name: 'Anexo', pageCount: 1 },
  ],
  signers: [
    { name: 'Juan Ríos', signedOn: '14/12/2026' },
    { name: 'Rosa Vargas', signedOn: '15/12/2026' },
  ],
};

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('CompletedCopyPage (FR-07-031)', () => {
  let fixture: ComponentFixture<CompletedCopyPage>;
  let http: HttpTestingController;

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => root().textContent ?? '';
  const render = async () => {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CompletedCopyPage);
    fixture.componentRef.setInput('token', 'tok.1.sig');
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  it('FR-07-031: opens without a code, with the downloads, signers and documents', async () => {
    http.expectOne(BASE).flush(READY);
    await render();
    expect(root().querySelector('h1')?.textContent?.trim()).toBe('Contrato de arrendamiento');
    expect(text()).toContain('Sellado el 15/12/2026');
    expect(text()).toContain('Enviado por Ana Pérez, de Notaría Uno.');
    expect(root().querySelector('[data-download="documents"]')?.getAttribute('href')).toBe(
      `${BASE}/documents`,
    );
    expect(root().querySelector('[data-download="certificate"]')?.getAttribute('href')).toBe(
      `${BASE}/certificate`,
    );
    expect(text()).toContain('Juan Ríos');
    expect(text()).toContain('Firmó el 15/12/2026');
    expect(text()).toContain('3 páginas');
    expect(text()).toContain('1 página');
    expect(text()).toContain('Este enlace funciona hasta el 14/01/2027.');
  });

  it('FR-06-055: links the verification code to /verificar', async () => {
    http.expectOne(BASE).flush(READY);
    await render();
    const verify = root().querySelector<HTMLAnchorElement>('[data-verify] a');
    expect(verify?.getAttribute('href')).toBe('/verificar/ABCD-EFGH-JKMN');
  });

  it('FR-07-031: past 30 days it sends the signer to the code path (FR-06-051)', async () => {
    http.expectOne(BASE).flush({ state: 'closed', openUntil: '14/01/2027' });
    await render();
    expect(text()).toContain('El enlace de descarga venció');
    expect(root().querySelector('a[href="/firmar/tok.1.sig"]')?.textContent).toContain(
      'Continuar con un código',
    );
    expect(root().querySelector('[data-download]')).toBeNull();
  });

  it('FR-06-043: while sealing runs it says so', async () => {
    http.expectOne(BASE).flush({ state: 'sealing' });
    await render();
    expect(text()).toContain('Estamos sellando el documento');
  });

  it('FR-04-003: an unknown link explains itself without content', async () => {
    http
      .expectOne(BASE)
      .flush({ reason: 'link.invalid', params: {} }, { status: 404, statusText: 'Not Found' });
    await render();
    expect(text()).toContain('Este enlace no es válido.');
  });
});
