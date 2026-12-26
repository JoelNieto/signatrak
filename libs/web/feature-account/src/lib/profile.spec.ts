import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AccountProfile,
  AccountSecurity,
  AuthCallError,
  MemberSession,
} from '@signatrak/web/data-access';
import { describeDevice } from './device';
import { NotificationsSection } from './notifications-section';
import { problemOf } from './profile-errors';
import { SessionsSection } from './sessions-section';
import { SignatureSection } from './signature-section';
import { TwoFactorSection } from './two-factor-section';

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,QR') },
}));

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('describeDevice (FR-01-014)', () => {
  it('names common browsers and systems', () => {
    expect(
      describeDevice(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      ),
    ).toEqual({ navegador: 'Chrome', sistema: 'Windows' });
    expect(
      describeDevice(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ navegador: 'Safari', sistema: 'iOS' });
    expect(describeDevice('curl/8.0')).toBeNull();
    expect(describeDevice(null)).toBeNull();
  });
});

describe('problemOf', () => {
  it('maps Better Auth codes to es-PA messages', () => {
    expect(problemOf(new AuthCallError(400, 'INVALID_PASSWORD')).key).toBe(
      'profile.password.wrong',
    );
    expect(problemOf(new AuthCallError(400, 'INVALID_CODE')).key).toBe('auth.mfa.invalid');
    expect(problemOf(new AuthCallError(429, undefined)).key).toBe('auth.rateLimited');
  });
});

describe('profile sections', () => {
  const member = signal({
    id: 'u1',
    name: 'Ana',
    email: 'ana@notaria.pa',
    twoFactorEnabled: false,
    activeOrganizationId: 'o1',
    organizations: [{ id: 'o1', name: 'Notaría', role: 'owner' }],
    notificationPreferences: {
      recipientSigned: true,
      envelopeCompleted: true,
      expiringSoon: true,
    },
  });
  const security = {
    enableTwoFactor: vi.fn(),
    confirmTwoFactor: vi.fn(),
    disableTwoFactor: vi.fn(),
    newRecoveryCodes: vi.fn(),
    listSessions: vi.fn(),
    currentSessionToken: vi.fn(),
    revokeSession: vi.fn(),
    revokeOtherSessions: vi.fn(),
  };
  const profile = {
    setTwoFactor: vi.fn((enabled: boolean) =>
      member.update((m) => ({ ...m, twoFactorEnabled: enabled })),
    ),
    savedSignatures: vi.fn(),
    saveSignature: vi.fn(),
    deleteSignature: vi.fn(),
    setNotificationPreference: vi.fn(async (key: string, on: boolean) =>
      member.update((m) => ({
        ...m,
        notificationPreferences: { ...m.notificationPreferences, [key]: on },
      })),
    ),
  };

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    member.update((m) => ({ ...m, twoFactorEnabled: false }));
    TestBed.configureTestingModule({
      providers: [
        { provide: AccountSecurity, useValue: security },
        { provide: AccountProfile, useValue: profile },
        { provide: MemberSession, useValue: { member } },
      ],
    });
  });

  afterEach(() => vi.clearAllMocks());

  async function render<T>(fixture: ComponentFixture<T>) {
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const submit = (root: HTMLElement) =>
    root.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  const set = (root: HTMLElement, name: string, value: string) => {
    const el = root.querySelector<HTMLInputElement>(`[name="${name}"]`);
    if (!el) throw new Error(`no field ${name}`);
    el.value = value;
  };
  const click = (root: HTMLElement, text: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)?.click();

  it('FR-01-020: password, scan, confirm one code, then the 10 recovery codes', async () => {
    const codes = Array.from({ length: 10 }, (_, i) => `code-${i}`);
    security.enableTwoFactor.mockResolvedValue({
      totpURI: 'otpauth://totp/SignaTrak:ana?secret=JBSWY3DPEHPK3PXP&issuer=SignaTrak',
      backupCodes: codes,
    });
    security.confirmTwoFactor.mockResolvedValue({});
    const fixture = TestBed.createComponent(TwoFactorSection);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('Desactivada.');

    click(root, 'Activar verificación en dos pasos');
    await render(fixture);
    set(root, 'password', 'una frase larga y segura');
    submit(root);
    await render(fixture);
    expect(security.enableTwoFactor).toHaveBeenCalledWith('una frase larga y segura');
    expect(root.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,QR');
    expect(root.querySelector('[data-secret]')?.textContent).toContain('JBSWY3DPEHPK3PXP');

    set(root, 'code', '123 456');
    submit(root);
    await render(fixture);
    expect(security.confirmTwoFactor).toHaveBeenCalledWith('123456');
    expect(root.querySelectorAll('[data-recovery-codes] li')).toHaveLength(10);
    click(root, 'Listo');
    await render(fixture);
    expect(root.textContent).toContain('Activada.');
  });

  it('FR-01-022: turning it off asks for the password and a code, and shows a wrong code', async () => {
    member.update((m) => ({ ...m, twoFactorEnabled: true }));
    security.disableTwoFactor.mockRejectedValueOnce(new AuthCallError(400, 'INVALID_CODE'));
    security.disableTwoFactor.mockResolvedValueOnce({});
    const fixture = TestBed.createComponent(TwoFactorSection);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    click(root, 'Desactivar');
    await render(fixture);
    set(root, 'password', 'una frase larga y segura');
    set(root, 'code', '000000');
    submit(root);
    await render(fixture);
    expect(root.textContent).toContain('El código no es correcto.');
    set(root, 'code', '123456');
    submit(root);
    await render(fixture);
    expect(security.disableTwoFactor).toHaveBeenLastCalledWith(
      'una frase larga y segura',
      '123456',
    );
    expect(root.textContent).toContain('Desactivaste la verificación en dos pasos.');
  });

  it('FR-01-014: lists sessions with this one first, and ends the others', async () => {
    const chrome =
      'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
    security.listSessions.mockResolvedValue([
      {
        id: 's1',
        token: 'a',
        userAgent: chrome,
        ipAddress: '190.0.0.7',
        createdAt: '2026-12-10T10:00:00Z',
        updatedAt: '2026-12-13T10:00:00Z',
      },
      {
        id: 's2',
        token: 'b',
        userAgent: null,
        ipAddress: null,
        createdAt: '2026-12-11T10:00:00Z',
        updatedAt: '2026-12-12T10:00:00Z',
      },
    ]);
    security.currentSessionToken.mockResolvedValue('b');
    security.revokeOtherSessions.mockResolvedValue({});
    const fixture = TestBed.createComponent(SessionsSection);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const items = root.querySelectorAll('[data-sessions] li');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('Esta sesión');
    expect(items[1]?.textContent).toContain('Chrome en Windows');
    expect(items[1]?.textContent).toContain('IP 190.0.0.7');
    click(root, 'Cerrar las demás sesiones');
    await render(fixture);
    expect(security.revokeOtherSessions).toHaveBeenCalled();
  });

  it('FR-07-052: Notificaciones turns one member email off', async () => {
    const fixture = TestBed.createComponent(NotificationsSection);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect([...boxes].map((b) => b.checked)).toEqual([true, true, true]);
    expect(root.textContent).toContain('siempre se envían');

    const signed = root.querySelector<HTMLInputElement>('[data-preference="recipientSigned"]');
    if (!signed) throw new Error('no checkbox');
    signed.checked = false;
    signed.dispatchEvent(new Event('change'));
    await render(fixture);
    expect(profile.setNotificationPreference).toHaveBeenCalledWith('recipientSigned', false);
    expect(member().notificationPreferences.recipientSigned).toBe(false);
    expect(root.textContent).toContain('Guardado.');
  });

  it('FR-01-051: shows what is saved, asks for a drawing before saving, and deletes', async () => {
    const image = { method: 'draw', imageUrl: 'https://s3.test/firma.png' };
    profile.savedSignatures.mockResolvedValue({ signature: image, initials: null });
    profile.deleteSignature.mockResolvedValue({ signature: null, initials: null });
    const fixture = TestBed.createComponent(SignatureSection);
    await render(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const row = (kind: string) => root.querySelector(`[data-signature="${kind}"]`) as HTMLElement;
    expect(row('signature').querySelector('img')?.getAttribute('src')).toBe(image.imageUrl);
    expect(row('initials').textContent).toContain('Sin guardar');

    click(row('initials'), 'Agregar');
    await render(fixture);
    // FR-04-031: typed initials start from the member's name; members are tú.
    expect(root.textContent).toContain('Tus iniciales');
    expect(root.querySelector<HTMLInputElement>('st-signature-pad input')?.value).toBe('A');
    click(root, 'Dibujar');
    await render(fixture);
    click(root, 'Guardar');
    await render(fixture);
    expect(root.textContent).toContain('Dibuja al menos un trazo.');
    expect(profile.saveSignature).not.toHaveBeenCalled();
    click(root, 'Cancelar');
    await render(fixture);
    expect(root.querySelector('st-signature-pad')).toBeNull();

    click(row('signature'), 'Eliminar');
    await render(fixture);
    expect(profile.deleteSignature).toHaveBeenCalledWith('signature');
    expect(row('signature').textContent).toContain('Sin guardar');
  });
});
