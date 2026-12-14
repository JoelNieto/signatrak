import { AuthCallError, describeError } from '@signatrak/web/data-access';
import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';

export interface Problem {
  key: MessageKey;
  params: MessageParams;
}

const CODE_KEYS: Record<string, MessageKey> = {
  INVALID_PASSWORD: 'profile.password.wrong',
  INVALID_EMAIL_OR_PASSWORD: 'profile.password.wrong',
  PASSWORD_TOO_SHORT: 'auth.password.tooShort',
  PASSWORD_TOO_LONG: 'auth.password.tooLong',
  PASSWORD_COMPROMISED: 'auth.password.breached',
  INVALID_CODE: 'auth.mfa.invalid',
  INVALID_TWO_FACTOR_COOKIE: 'auth.mfa.invalid',
  SESSION_EXPIRED: 'auth.session.expired',
};

/** Better Auth codes first, then the app's usual API error mapping. */
export function problemOf(error: unknown): Problem {
  if (error instanceof AuthCallError) {
    const key = error.code ? CODE_KEYS[error.code] : undefined;
    if (key) return { key, params: {} };
    if (error.status === 429) return { key: 'auth.rateLimited', params: {} };
    return { key: 'auth.error', params: {} };
  }
  return describeError(error);
}
