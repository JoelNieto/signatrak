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
    case 'smsDailyLimit':
      return { key: 'sign.smsDailyLimit' };
    case 'sessionRequired':
      return { key: 'sign.sessionExpired' };
    case 'consentRequired':
      return { key: 'sign.consentRequired' };
    case 'fieldsIncomplete':
      return { key: 'sign.fieldsIncomplete' };
    case 'documentChanged':
      return { key: 'sign.documentChanged' };
    case 'notSealed':
      return { key: 'sign.notSealed' };
    case 'textTooLong':
      return { key: 'sign.textTooLong', params: { max: Number(p['max'] ?? 0) } };
    case 'textUnprintable':
      return {
        key: 'sign.textUnprintable',
        params: { caracteres: String(p['caracteres'] ?? '') },
      };
    case 'textDoesNotFit':
      return { key: 'sign.textDoesNotFit' };
    case 'notAnOption':
      return { key: 'sign.notAnOption' };
    case 'signatureEmpty':
      return { key: 'sign.adopt.drawEmpty' };
    case 'signatureTooLarge':
      return { key: 'sign.adopt.tooLarge' };
    case 'signatureInvalidType':
      return { key: 'sign.adopt.wrongType' };
    case 'invalidTypedSignature':
      return { key: 'sign.adopt.typeTooLong', params: { max: Number(p['max'] ?? 0) } };
    default:
      return { key: 'sign.error' };
  }
}
