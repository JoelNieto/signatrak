import { createHash, webcrypto } from 'node:crypto';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VerifyPage } from './verify.page';

const RESULT = {
  verificationCode: '7K2M-9QXD-4TPA',
  envelopeTitle: 'Contrato de arrendamiento',
  organizationName: 'Notaría Uno',
  completedAt: '2026-12-13T03:00:00Z',
  sealedAt: '2026-12-13T03:01:00Z',
  finalHash: 'ab'.repeat(32),
  documentNames: ['contrato.pdf', 'anexo.pdf'],
  signers: [
    { name: 'Ana Pérez', email: 'an•••@cliente.com' },
    { name: 'Luis Gómez', email: 'lu•••@cliente.com' },
  ],
  chainIntact: true,
};

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('VerifyPage (FRD-06)', () => {
  let fixture: ComponentFixture<VerifyPage>;
  let http: HttpTestingController;

  const root = () => fixture.nativeElement as HTMLElement;
  const text = () => root().textContent ?? '';
  const render = async () => {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(() => {
    // jsdom has no SubtleCrypto; browsers do.
    vi.stubGlobal('crypto', webcrypto);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(VerifyPage);
  });

  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
  });

  async function open(code?: string) {
    if (code) fixture.componentRef.setInput('code', code);
    fixture.detectChanges();
    await render();
  }

  it('FR-06-052: offers a code field and "Elegir PDF", addressing the visitor as usted', async () => {
    await open();
    expect(text()).toContain('Verificar un documento');
    expect(text()).toContain('Ingrese el código de verificación');
    expect(text()).toContain('Elegir PDF');
    expect(root().querySelector('#st-verify-code')).not.toBeNull();
  });

  it('AC-06-15 / FR-06-055: /verificar/{code} runs the lookup and shows the match', async () => {
    await open('7k2m-9qxd-4tpa');
    http.expectOne('/v1/verify/7K2M9QXD4TPA').flush(RESULT);
    await render();
    expect(root().querySelector('[data-match]')?.textContent).toContain('Documento verificado');
    expect(text()).toContain('El sobre con este código fue completado en SignaTrak el');
    for (const shown of [
      'Contrato de arrendamiento',
      'Notaría Uno',
      'contrato.pdf',
      'anexo.pdf',
      'Ana Pérez',
      'an•••@cliente.com',
      '7K2M-9QXD-4TPA',
      'Registro de auditoría íntegro',
    ]) {
      expect(text()).toContain(shown);
    }
  });

  it('AC-06-13: a picked PDF is hashed in the browser and only the hash is sent', async () => {
    await open();
    const bytes = new TextEncoder().encode('%PDF-1.7 sellado');
    const expected = createHash('sha256').update(bytes).digest('hex');
    const input = root().querySelector<HTMLInputElement>('[data-pick-pdf]');
    // jsdom's File has no arrayBuffer(); browsers' does.
    const file = {
      name: 'contrato-firmado.pdf',
      type: 'application/pdf',
      arrayBuffer: async () => bytes.buffer,
    };
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input?.dispatchEvent(new Event('change'));
    let request: ReturnType<HttpTestingController['expectOne']> | undefined;
    await vi.waitFor(() => {
      request = http.expectOne('/v1/verify/hash');
    });
    expect(request?.request.method).toBe('POST');
    expect(request?.request.body).toEqual({ sha256: expected });
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    request?.flush(RESULT);
    await render();
    expect(text()).toContain('Este PDF fue completado en SignaTrak el');
  });

  it('AC-06-14 / FR-06-054: no match explains that any change breaks it', async () => {
    await open('7K2M-9QXD-4TPA');
    http.expectOne('/v1/verify/7K2M9QXD4TPA').flush({}, { status: 404, statusText: 'Not Found' });
    await render();
    expect(text()).toContain('No encontramos este documento');
    expect(text()).toContain('incluso guardarlo de nuevo');
    expect(text()).toContain('Verificar otro documento');
  });

  it('AC-06-16 / BR-06-05: too many lookups shows verify.rateLimited', async () => {
    await open('7K2M-9QXD-4TPA');
    http
      .expectOne('/v1/verify/7K2M9QXD4TPA')
      .flush({}, { status: 429, statusText: 'Too Many Requests' });
    await render();
    expect(text()).toContain('Demasiadas consultas. Inténtelo de nuevo en un minuto.');
  });

  it('FR-06-005: a broken audit chain is shown as a warning', async () => {
    await open('7K2M-9QXD-4TPA');
    http.expectOne('/v1/verify/7K2M9QXD4TPA').flush({ ...RESULT, chainIntact: false });
    await render();
    expect(text()).toContain('El registro de auditoría de este sobre no coincide');
  });

  it('BR-06-04: the form checks the code and opens /verificar/{code}', async () => {
    await open();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const input = root().querySelector<HTMLInputElement>('#st-verify-code');
    const form = input?.closest('form');
    if (!input || !form) throw new Error('no form');
    input.value = 'abc';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await render();
    expect(text()).toContain('Revise el código');
    expect(navigate).not.toHaveBeenCalled();

    input.value = '7k2m 9qxd 4tpa';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(navigate).toHaveBeenCalledWith(['/verificar', '7K2M-9QXD-4TPA']);
  });
});
