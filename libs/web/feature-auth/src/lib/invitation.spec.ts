import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitationPage } from './invitation.page';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const TOKEN = 'tok_abcdefghijklmnopqrstuvwxyz';

describe('invitation page (FR-02-002, FR-02-006)', () => {
  let http: HttpTestingController;
  let router: Router;
  let fixture: ComponentFixture<InvitationPage>;
  const assign = vi.fn();

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(InvitationPage);
    (fixture.componentInstance as unknown as { openApp: (p: string) => void }).openApp = assign;
    fixture.componentRef.setInput('token', TOKEN);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    assign.mockReset();
  });

  async function preview(body: unknown, status = 200) {
    const req = http.expectOne(`/v1/invitations/${TOKEN}`);
    if (status === 200) req.flush(body);
    else req.flush(body, { status, statusText: 'x' });
    await settle();
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('AC-02-05: an expired or replaced link explains itself', async () => {
    await preview({ reason: 'invitationExpired' }, 404);
    expect(text()).toContain('Esta invitación venció o ya se usó');
  });

  it('AC-02-02: without an account, name and password create it and open the app', async () => {
    await preview({
      organizationName: 'Notaría Central',
      email: 'ana@cliente.com',
      accountExists: false,
    });
    expect(text()).toContain('Notaría Central');
    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('#st-inv-name') as HTMLInputElement).value = 'Ana Pérez';
    (el.querySelector('#st-inv-password') as HTMLInputElement).value = 'una frase larga y segura';
    el.querySelector('form')?.dispatchEvent(new Event('submit'));
    const req = http.expectOne(`/v1/invitations/${TOKEN}/accept`);
    expect(req.request.body).toEqual({ name: 'Ana Pérez', password: 'una frase larga y segura' });
    req.flush({ organizationId: 'o1' });
    await settle();
    expect(assign).toHaveBeenCalledWith('/');
  });

  it('AC-02-03: with an account but signed out, sign-in comes first and returns here', async () => {
    await preview({ organizationName: 'Notaría', email: 'luis@cliente.com', accountExists: true });
    (fixture.nativeElement as HTMLElement).querySelector('button')?.click();
    http
      .expectOne(`/v1/invitations/${TOKEN}/accept`)
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect(router.navigate).toHaveBeenCalledWith(['/iniciar-sesion'], {
      queryParams: { volver: `/invitacion/${TOKEN}` },
    });
  });

  it('AC-02-04: signed in as someone else, it says whose invitation it is', async () => {
    await preview({ organizationName: 'Notaría', email: 'ana@cliente.com', accountExists: true });
    (fixture.nativeElement as HTMLElement).querySelector('button')?.click();
    http
      .expectOne(`/v1/invitations/${TOKEN}/accept`)
      .flush(
        { reason: 'wrongAccount', params: { email: 'ana@cliente.com' } },
        { status: 409, statusText: 'Conflict' },
      );
    await settle();
    fixture.detectChanges();
    expect(text()).toContain('Esta invitación es para ana@cliente.com');
    expect(assign).not.toHaveBeenCalled();
  });
});
