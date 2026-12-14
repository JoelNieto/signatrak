import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';

/*
 * The account screens call Better Auth's endpoints under /v1/auth with
 * HttpClient only (lightweight, like the signer ceremony). The session cookie
 * is HttpOnly and set by the server; this code never sees it.
 */
const BASE = '/v1/auth';

export interface AuthProblem {
  key: MessageKey;
  params: MessageParams;
}

export type AuthResult<T = void> = { ok: true; value: T } | { ok: false; problem: AuthProblem };

export type SignInResult =
  { kind: 'signedIn' } | { kind: 'secondFactor' } | { kind: 'verifyEmail' };

/** Better Auth's and our hooks' error codes → es-PA messages (FRD-01 "Key messages"). */
const CODE_KEYS: Record<string, MessageKey> = {
  INVALID_EMAIL_OR_PASSWORD: 'auth.signIn.failed',
  ACCOUNT_LOCKED: 'auth.signIn.locked',
  PASSWORD_TOO_SHORT: 'auth.password.tooShort',
  PASSWORD_TOO_LONG: 'auth.password.tooLong',
  PASSWORD_COMPROMISED: 'auth.password.breached',
  PASSWORD_TOO_OBVIOUS: 'auth.password.obvious',
  ORGANIZATION_NAME_REQUIRED: 'auth.field.required',
  INVALID_EMAIL: 'auth.field.emailInvalid',
  INVALID_OTP: 'auth.verify.invalid',
  OTP_EXPIRED: 'auth.verify.invalid',
  TOO_MANY_ATTEMPTS: 'auth.verify.invalid',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'auth.verify.invalid',
  INVALID_CODE: 'auth.mfa.invalid',
  INVALID_BACKUP_CODE: 'auth.mfa.invalid',
  INVALID_TWO_FACTOR_COOKIE: 'auth.mfa.expired',
  INVALID_TOKEN: 'auth.reset.invalidLink',
};

export function problemFrom(error: unknown): AuthProblem {
  if (error instanceof HttpErrorResponse) {
    const body = (error.error ?? {}) as { code?: string; minutos?: number };
    const key = body.code ? CODE_KEYS[body.code] : undefined;
    if (key === 'auth.signIn.locked') return { key, params: { minutos: body.minutos ?? 15 } };
    if (key) return { key, params: {} };
    if (error.status === 429) return { key: 'auth.rateLimited', params: {} };
  }
  return { key: 'auth.error', params: {} };
}

@Injectable({ providedIn: 'root' })
export class AuthApi {
  private readonly http = inject(HttpClient);

  /** FR-01-001: creates the user, the organization and the Owner membership. */
  signUp(input: { name: string; email: string; password: string; organizationName: string }) {
    return this.call<void>('/sign-up/email', input);
  }

  /** FR-01-002: the 6-digit code (or the link's code) verifies the address and signs in. */
  verifyEmail(email: string, otp: string) {
    return this.call<void>('/email-otp/verify-email', { email, otp });
  }

  resendCode(email: string) {
    return this.call<void>('/email-otp/send-verification-otp', {
      email,
      type: 'email-verification',
    });
  }

  /**
   * FR-01-010, FR-01-013: `remember` picks the long session; otherwise the
   * cookie ends with the browser. An unverified address gets a new code (FR-01-003).
   */
  async signIn(
    email: string,
    password: string,
    remember: boolean,
  ): Promise<AuthResult<SignInResult>> {
    try {
      const body = await firstValueFrom(
        this.http.post<{ twoFactorRedirect?: boolean }>(`${BASE}/sign-in/email`, {
          email,
          password,
          rememberMe: remember,
        }),
      );
      return { ok: true, value: { kind: body?.twoFactorRedirect ? 'secondFactor' : 'signedIn' } };
    } catch (error) {
      if (
        error instanceof HttpErrorResponse &&
        error.status === 403 &&
        (error.error as { code?: string } | null)?.code === 'EMAIL_NOT_VERIFIED'
      ) {
        return { ok: true, value: { kind: 'verifyEmail' } };
      }
      return { ok: false, problem: problemFrom(error) };
    }
  }

  /** FR-01-021: a code from the authenticator app, or a single-use recovery code. */
  verifySecondFactor(code: string, recovery: boolean) {
    return recovery
      ? this.call<void>('/two-factor/verify-backup-code', { code })
      : this.call<void>('/two-factor/verify-totp', { code });
  }

  /** FR-01-030: the answer is the same whether or not the email has an account. */
  requestReset(email: string) {
    return this.call<void>('/request-password-reset', { email });
  }

  /** FR-01-031: ends every session of the user. */
  resetPassword(token: string, newPassword: string) {
    return this.call<void>('/reset-password', { token, newPassword });
  }

  /** FR-01-015: ends the session on the server, not only the cookie. */
  signOut() {
    return this.call<void>('/sign-out', {});
  }

  private async call<T>(path: string, body: unknown): Promise<AuthResult<T>> {
    try {
      const value = await firstValueFrom(this.http.post<T>(`${BASE}${path}`, body));
      return { ok: true, value };
    } catch (error) {
      return { ok: false, problem: problemFrom(error) };
    }
  }
}
