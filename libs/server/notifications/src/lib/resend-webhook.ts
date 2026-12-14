import { createHmac, timingSafeEqual } from 'node:crypto';
import type { DeliveryEvent } from '@signatrak/shared/domain';

/** The part of a Resend `email.*` webhook body that FRD-07 reads. */
export interface ResendWebhookEvent {
  type: string;
  created_at?: string;
  data?: {
    email_id?: string;
    created_at?: string;
    bounce?: { type?: string; subType?: string; message?: string };
  };
}

export class WebhookSignatureInvalid extends Error {}

/** Svix, which signs Resend's webhooks, refuses timestamps further off than this. */
const TOLERANCE_SECONDS = 5 * 60;

/**
 * FR-07-020: checks a Resend webhook's Svix signature over the raw body and
 * returns the parsed event. Throws WebhookSignatureInvalid otherwise (AC-07-08).
 */
export function verifyResendWebhook(
  secret: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  rawBody: Buffer,
  now: Date = new Date(),
): ResendWebhookEvent {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) throw new WebhookSignatureInvalid('missing headers');
  const seconds = Number(timestamp);
  if (!Number.isInteger(seconds) || Math.abs(now.getTime() / 1000 - seconds) > TOLERANCE_SECONDS) {
    throw new WebhookSignatureInvalid('timestamp out of tolerance');
  }
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest();
  const matches = signature.split(' ').some((part) => {
    const [version, value] = part.split(',');
    if (version !== 'v1' || !value) return false;
    const given = Buffer.from(value, 'base64');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!matches) throw new WebhookSignatureInvalid('signature mismatch');
  return JSON.parse(rawBody.toString('utf8')) as ResendWebhookEvent;
}

/** FR-07-020: the Resend event types FRD-07 tracks; opens and clicks are not (FR-07-023). */
export function deliveryEventOf(type: string): DeliveryEvent | null {
  switch (type) {
    case 'email.delivered':
      return 'delivered';
    case 'email.delivery_delayed':
      return 'delayed';
    case 'email.bounced':
    case 'email.suppressed':
      return 'bounced';
    case 'email.complained':
      return 'complained';
    case 'email.failed':
      return 'failed';
    default:
      return null;
  }
}
