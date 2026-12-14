import { inject, Injectable } from '@angular/core';
import { DATA_ACCESS_CONFIG } from './config';
import { SessionState } from './session-state';

/** A Better Auth call that failed: its error `code` decides the message. */
export class AuthCallError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
  ) {
    super(`auth ${status} ${code ?? ''}`);
  }
}

export interface ActiveSession {
  id: string;
  token: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * The profile's security actions (FR-01-014, FR-01-020..022, FR-01-032),
 * through Better Auth's endpoints under /v1/auth with the session cookie.
 */
@Injectable({ providedIn: 'root' })
export class AccountSecurity {
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly session = inject(SessionState);

  /** FR-01-032: asks for the current password and ends every other session. */
  changePassword(currentPassword: string, newPassword: string) {
    return this.post('/change-password', {
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    });
  }

  /** FR-01-020 step 1: the secret as an otpauth URI, and 10 recovery codes. */
  enableTwoFactor(password: string) {
    return this.post<{ totpURI: string; backupCodes: string[] }>('/two-factor/enable', {
      password,
    });
  }

  /** FR-01-020 step 2: one code from the app switches it on. */
  confirmTwoFactor(code: string) {
    return this.post('/two-factor/verify-totp', { code });
  }

  /** FR-01-022: password and a current code. */
  disableTwoFactor(password: string, code: string) {
    return this.post('/two-factor/disable', { password, code });
  }

  /** FR-01-022: password and a current code. */
  newRecoveryCodes(password: string, code: string) {
    return this.post<{ backupCodes: string[] }>('/two-factor/generate-backup-codes', {
      password,
      code,
    });
  }

  /** FR-01-014. */
  listSessions() {
    return this.get<ActiveSession[]>('/list-sessions');
  }

  async currentSessionToken(): Promise<string | null> {
    const found = await this.get<{ session?: { token?: string } } | null>('/get-session');
    return found?.session?.token ?? null;
  }

  revokeSession(token: string) {
    return this.post('/revoke-session', { token });
  }

  /** "Cerrar las demás sesiones". */
  revokeOtherSessions() {
    return this.post('/revoke-other-sessions', {});
  }

  /** FR-01-040: makes another organization active, then the app reloads its data. */
  async switchOrganization(organizationId: string): Promise<void> {
    await this.send(`${this.config.restUrl}/session/organization`, 'POST', { organizationId });
  }

  private get<T>(path: string): Promise<T> {
    return this.send<T>(`${this.config.restUrl}/auth${path}`, 'GET');
  }

  private post<T = unknown>(path: string, body: unknown): Promise<T> {
    return this.send<T>(`${this.config.restUrl}/auth${path}`, 'POST', body);
  }

  private async send<T>(url: string, method: string, body?: unknown): Promise<T> {
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : null;
    if (res.status === 401 && !(json as { code?: string } | null)?.code) this.session.expired();
    if (!res.ok) {
      throw new AuthCallError(res.status, (json as { code?: string } | null)?.code ?? undefined);
    }
    return json as T;
  }
}
