import { ClientError } from 'graphql-request';
import { isMessageKey, type MessageKey, type MessageParams } from '@signatrak/shared/i18n';

/** A REST call that failed with a JSON body (`reason`, `params` for rule errors). */
export class RestError extends Error {
  constructor(
    readonly status: number,
    readonly body: { reason?: string; params?: Record<string, unknown>; message?: unknown },
  ) {
    super(`REST ${status}`);
  }
}

export interface ErrorMessage {
  key: MessageKey;
  params: MessageParams;
}

/** Reasons whose message lives under another feature's keys (FRD-03 "Key messages"). */
const REASON_KEYS: Record<string, MessageKey> = {
  remindTooSoon: 'remind.tooSoon',
  invalidVoidReason: 'void.reasonLength',
};

const CODE_KEYS: Record<string, MessageKey> = {
  NOT_FOUND: 'error.notFound',
  FORBIDDEN: 'error.forbidden',
  CONFLICT: 'error.conflict',
  RATE_LIMITED: 'error.rateLimited',
  UNAUTHENTICATED: 'error.unauthenticated',
};

/**
 * Turns an API error into an i18n message. Rule errors carry a stable reason
 * (RuleViolation/StateConflict on the server); anything else gets a generic,
 * actionable message rather than technical detail.
 */
export function describeError(error: unknown): ErrorMessage {
  let reason: string | undefined;
  let params: Record<string, unknown> = {};
  let code: string | undefined;

  if (error instanceof ClientError) {
    const ext = error.response.errors?.[0]?.extensions as
      { code?: string; reason?: string; params?: Record<string, unknown> } | undefined;
    reason = ext?.reason;
    params = ext?.params ?? {};
    code = ext?.code;
  } else if (error instanceof RestError) {
    reason = error.body.reason;
    params = error.body.params ?? {};
    code = { 404: 'NOT_FOUND', 403: 'FORBIDDEN', 409: 'CONFLICT', 429: 'RATE_LIMITED' }[
      error.status
    ];
  } else if (error instanceof TypeError) {
    return { key: 'error.network', params: {} };
  }

  const flat: MessageParams = Object.fromEntries(
    Object.entries(params).filter(
      (e): e is [string, string | number] => typeof e[1] === 'string' || typeof e[1] === 'number',
    ),
  );
  if (reason) {
    const candidates = [REASON_KEYS[reason], reason, `error.${reason}`];
    const key = candidates.find((k): k is MessageKey => !!k && isMessageKey(k));
    if (key) return { key, params: flat };
  }
  if (code && CODE_KEYS[code]) return { key: CODE_KEYS[code], params: flat };
  return { key: 'error.generic', params: {} };
}

/** The rule reason of an API error (e.g. "confirmSignerAndCopy"), if it has one. */
export function errorReason(error: unknown): string | undefined {
  if (error instanceof ClientError) {
    return (error.response.errors?.[0]?.extensions as { reason?: string } | undefined)?.reason;
  }
  if (error instanceof RestError) return error.body.reason;
  return undefined;
}
