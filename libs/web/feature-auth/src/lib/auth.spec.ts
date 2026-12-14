import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { problemFrom } from './auth-api';
import { safeReturnUrl } from './return-url';
import { SignInPage } from './sign-in.page';
import { SignUpPage } from './sign-up.page';
import { VerifyEmailPage } from './verify-email.page';
import { ResetPasswordPage } from './reset-password.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const failure = (status: number, body: unknown) =>
  new HttpErrorResponse({ status, error: body, url: '/v1/auth/x' });

describe('problemFrom (FRD-01 "Key messages")', () => {
  it('BR-01-04: a wrong email and a wrong password read the same', () => {
    expect(problemFrom(failure(401, { code: 'INVALID_EMAIL_OR_PASSWORD' })).key).toBe(
      'auth.signIn.failed',
    );
  });

  it('BR-01-05: a locked account says how long to wait', () => {
    expect(problemFrom(failure(429, { code: 'ACCOUNT_LOCKED', minutos: 12 }))).toEqual({
      key: 'auth.signIn.locked',
      params: { minutos: 12 },
    });
    expect(problemFrom(failure(429, {})).key).toBe('auth.rateLimited');
  });

  it('BR-01-01: breached and obvious passwords have their own messages', () => {
    expect(problemFrom(failure(400, { code: 'PASSWORD_COMPROMISED' })).key).toBe(
      'auth.password.breached',
    );
    expect(problemFrom(failure(400, { code: 'PASSWORD_TOO_OBVIOUS' })).key).toBe(
      'auth.password.obvious',
    );
  });

  it('anything else is a generic retry message', () => {
    expect(problemFrom(new Error('x')).key).toBe('auth.error');
  });
});

describe('safeReturnUrl (AC-01-11)', () => {
  it('keeps paths inside the app and refuses other sites', () => {
    expect(safeReturnUrl('/sobres/1?pestaña=2')).toBe('/sobres/1?pestaña=2');
    expect(safeReturnUrl('//evil.example')).toBe('/');
    expect(safeReturnUrl('/\\evil.example')).toBe('/');
    expect(safeReturnUrl('https://evil.example')).toBe('/');
    expect(safeReturnUrl(undefined)).toBe('/');
  });
});

describe('account screens', () => {
  let http: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  });

  afterEach(() => http.verify());

  async function render<T>(fixture: ComponentFixture<T>) {
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function fill(root: HTMLElement, values: Record<string, string | boolean>) {
    for (const [name, value] of Object.entries(values)) {
      const el = root.querySelector<HTMLInputElement>(`[name="${name}"]`);
      if (!el) throw new Error(`no field ${name}`);
      if (typeof value === 'boolean') el.checked = value;
      else el.value = value;
    }
  }

  const submit = (root: HTMLElement) =>
    root.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));

  it('FR-01-001: sign-up checks the fields first, then goes to the code screen', async () => {
    const fixture = TestBed.createComponent(SignUpPage);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h1')?.textContent).toContain('Crea tu cuenta');

    fill(root, { name: 'Ana', email: 'ana@notaria.pa', password: 'corta', organizationName: '' });
    submit(root);
    await render(fixture);
    http.expectNone('/v1/auth/sign-up/email');
    expect(root.textContent).toContain('Acepta los términos para continuar.');
    expect(root.querySelector('#st-su-password')?.getAttribute('aria-invalid')).toBe('true');

    fill(root, {
      password: 'una frase larga y segura',
      organizationName: 'Notaría Central',
      terms: true,
    });
    submit(root);
    const req = http.expectOne('/v1/auth/sign-up/email');
    expect(req.request.body).toEqual({
      name: 'Ana',
      email: 'ana@notaria.pa',
      password: 'una frase larga y segura',
      organizationName: 'Notaría Central',
    });
    req.flush({ token: null, user: {} });
    await render(fixture);
    expect(router.navigate).toHaveBeenCalledWith(['/verificar-correo'], {
      queryParams: { correo: 'ana@notaria.pa' },
    });
  });

  it('FR-01-002: the emailed link verifies on open and returns to the app', async () => {
    const fixture = TestBed.createComponent(VerifyEmailPage);
    fixture.componentRef.setInput('correo', 'ana@notaria.pa');
    fixture.componentRef.setInput('codigo', '123456');
    fixture.componentRef.setInput('volver', '/sobres/9');
    await render(fixture);
    const req = http.expectOne('/v1/auth/email-otp/verify-email');
    expect(req.request.body).toEqual({ email: 'ana@notaria.pa', otp: '123456' });
    req.flush({ status: true });
    await render(fixture);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/sobres/9');
  });

  it('FR-01-002: a wrong code says so and the code can be sent again', async () => {
    const fixture = TestBed.createComponent(VerifyEmailPage);
    fixture.componentRef.setInput('correo', 'ana@notaria.pa');
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    fill(root, { code: '000000' });
    submit(root);
    http
      .expectOne('/v1/auth/email-otp/verify-email')
      .flush({ code: 'INVALID_OTP' }, { status: 400, statusText: 'Bad Request' });
    await render(fixture);
    expect(root.textContent).toContain('El código no es correcto o ya venció.');

    root.querySelector<HTMLButtonElement>('button[type="button"]')?.click();
    const resend = http.expectOne('/v1/auth/email-otp/send-verification-otp');
    expect(resend.request.body).toEqual({ email: 'ana@notaria.pa', type: 'email-verification' });
    resend.flush({ success: true });
    await render(fixture);
    expect(root.textContent).toContain('Te enviamos un código nuevo.');
  });

  it('AC-01-04 / AC-01-11: a failed sign-in shows one message; the expired notice shows', async () => {
    const fixture = TestBed.createComponent(SignInPage);
    fixture.componentRef.setInput('expirada', '1');
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Tu sesión terminó.');
    fill(root, { email: 'ana@notaria.pa', password: 'equivocada' });
    submit(root);
    const req = http.expectOne('/v1/auth/sign-in/email');
    expect(req.request.body).toEqual({
      email: 'ana@notaria.pa',
      password: 'equivocada',
      rememberMe: true,
    });
    req.flush({ code: 'INVALID_EMAIL_OR_PASSWORD' }, { status: 401, statusText: 'Unauthorized' });
    await render(fixture);
    expect(root.textContent).toContain('Correo o contraseña incorrectos.');
  });

  it('FR-01-021: a second factor opens the code step, keeping the return path', async () => {
    const fixture = TestBed.createComponent(SignInPage);
    fixture.componentRef.setInput('volver', '/sobres/9');
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    fill(root, { email: 'ana@notaria.pa', password: 'una frase larga y segura', remember: false });
    submit(root);
    const req = http.expectOne('/v1/auth/sign-in/email');
    expect(req.request.body.rememberMe).toBe(false);
    req.flush({ twoFactorRedirect: true });
    await render(fixture);
    expect(router.navigate).toHaveBeenCalledWith(['/iniciar-sesion/codigo'], {
      queryParams: { volver: '/sobres/9' },
    });
  });

  it('AC-01-02: an unverified account goes to the code screen', async () => {
    const fixture = TestBed.createComponent(SignInPage);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    fill(root, { email: 'ana@notaria.pa', password: 'una frase larga y segura' });
    submit(root);
    http
      .expectOne('/v1/auth/sign-in/email')
      .flush({ code: 'EMAIL_NOT_VERIFIED' }, { status: 403, statusText: 'Forbidden' });
    await render(fixture);
    expect(router.navigate).toHaveBeenCalledWith(['/verificar-correo'], {
      queryParams: { correo: 'ana@notaria.pa', volver: '/' },
    });
  });

  it('FR-01-030 / BR-01-04: asking for a reset always shows the same answer', async () => {
    const fixture = TestBed.createComponent(ResetPasswordPage);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    fill(root, { email: 'nadie@notaria.pa' });
    submit(root);
    http
      .expectOne('/v1/auth/request-password-reset')
      .flush({}, { status: 500, statusText: 'Server Error' });
    await render(fixture);
    expect(root.textContent).toContain('Si hay una cuenta con ese correo');
  });

  it('FR-01-031: the emailed token sets a new password', async () => {
    const fixture = TestBed.createComponent(ResetPasswordPage);
    fixture.componentRef.setInput('token', 'tok');
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    fill(root, { password: 'otra frase larga y segura' });
    submit(root);
    const req = http.expectOne('/v1/auth/reset-password');
    expect(req.request.body).toEqual({ token: 'tok', newPassword: 'otra frase larga y segura' });
    req.flush({ status: true });
    await render(fixture);
    expect(root.textContent).toContain('Tu contraseña cambió');
  });
});
