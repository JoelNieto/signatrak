import type { MessageKey, MessageParams } from '@signatrak/shared/i18n';
import type { LinkProblem } from './signing-api';
import { SigningApiError } from './signing-api';

export interface Message {
  key: MessageKey;
  params?: MessageParams;
}

/** FR-04-003: the `sign.link.*` message for a link that no longer works. */
export function linkMessage(problem: LinkProblem, params: Record<string, unknown> = {}): Message {
  if (problem === 'signed' && params['sealed'] === true) return { key: 'sign.link.signedSealed' };
  return {
    key: `sign.link.${problem}` as MessageKey,
    params: Object.fromEntries(
      Object.entries(params).filter(([, v]) => typeof v === 'string' || typeof v === 'number'),
    ) as MessageParams,
  };
}

/** Maps an API refusal to what the signer reads (usted, XR-01). */
export function errorMessage(error: unknown): Message {
  if (!(error instanceof SigningApiError)) return { key: 'sign.error' };
  const p = error.params;
  switch (error.reason) {
    case 'network':
      return { key: 'sign.errorNetwork' };
    case 'codeInvalid':
      return { key: 'sign.codeInvalid', params: { n: Number(p['n'] ?? 0) } };
    case 'codeExpired':
      return { key: 'sign.codeExpired' };
    case 'locked':
      return { key: 'sign.locked' };
    case 'codeTooSoon':
      return { key: 'sign.codeTooSoon', params: { s: Number(p['retryAfterSeconds'] ?? 60) } };
    case 'codeHourlyLimit':
      return {
        key: 'sign.codeHourlyLimit',
        params: { min: Math.max(1, Math.ceil(Number(p['retryAfterSeconds'] ?? 60) / 60)) },
      };
    case 'sessionRequired':
      return { key: 'sign.sessionExpired' };
    default:
      return { key: 'sign.error' };
  }
}
