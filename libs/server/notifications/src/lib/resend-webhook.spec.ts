import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deliveryEventOf, verifyResendWebhook, WebhookSignatureInvalid } from './resend-webhook';

const secret = `whsec_${Buffer.from('a-webhook-secret-of-some-length').toString('base64')}`;
const body = Buffer.from(JSON.stringify({ type: 'email.bounced', data: { email_id: 'm-1' } }));
const now = new Date('2026-12-14T12:00:00Z');
const timestamp = String(Math.floor(now.getTime() / 1000));

function sign(id: string, ts: string, raw: Buffer, key = secret): string {
  const mac = createHmac('sha256', Buffer.from(key.replace(/^whsec_/, ''), 'base64'))
    .update(`${id}.${ts}.${raw.toString('utf8')}`)
    .digest('base64');
  return `v1,${mac}`;
}

describe('verifyResendWebhook (FR-07-020)', () => {
  it('accepts a correctly signed body and returns the event', () => {
    const signature = `v1,bm90LXRoaXMtb25l ${sign('msg_1', timestamp, body)}`;
    expect(verifyResendWebhook(secret, { id: 'msg_1', timestamp, signature }, body, now)).toEqual({
      type: 'email.bounced',
      data: { email_id: 'm-1' },
    });
  });

  it('AC-07-08: refuses a wrong signature, a changed body, an old timestamp or missing headers', () => {
    const good = sign('msg_1', timestamp, body);
    const attempt =
      (h: object, raw = body) =>
      () =>
        verifyResendWebhook(secret, h, raw, now);
    expect(
      attempt({
        id: 'msg_1',
        timestamp,
        signature: sign('msg_1', timestamp, body, 'whsec_b3RoZXI='),
      }),
    ).toThrow(WebhookSignatureInvalid);
    expect(
      attempt({ id: 'msg_1', timestamp, signature: good }, Buffer.from('{"type":"x"}')),
    ).toThrow(WebhookSignatureInvalid);
    expect(attempt({ id: 'msg_2', timestamp, signature: good })).toThrow(WebhookSignatureInvalid);
    const old = String(Number(timestamp) - 600);
    expect(attempt({ id: 'msg_1', timestamp: old, signature: sign('msg_1', old, body) })).toThrow(
      /tolerance/,
    );
    expect(attempt({ id: 'msg_1', timestamp })).toThrow(/missing/);
  });
});

describe('deliveryEventOf (FR-07-020, FR-07-023)', () => {
  it('maps the tracked Resend events and ignores opens and clicks', () => {
    expect(deliveryEventOf('email.delivered')).toBe('delivered');
    expect(deliveryEventOf('email.delivery_delayed')).toBe('delayed');
    expect(deliveryEventOf('email.bounced')).toBe('bounced');
    expect(deliveryEventOf('email.suppressed')).toBe('bounced');
    expect(deliveryEventOf('email.complained')).toBe('complained');
    expect(deliveryEventOf('email.failed')).toBe('failed');
    expect(deliveryEventOf('email.opened')).toBeNull();
    expect(deliveryEventOf('email.clicked')).toBeNull();
    expect(deliveryEventOf('email.sent')).toBeNull();
  });
});
