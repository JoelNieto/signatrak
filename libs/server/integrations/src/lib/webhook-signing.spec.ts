import { describe, expect, it } from 'vitest';
import { Webhook } from 'standardwebhooks';
import { generateWebhookSecret, webhookHeaders } from './webhook-signing';

describe('Standard Webhooks signing (D7, FR-08-042)', () => {
  it('verifies with the official library, with one secret or two after a rotation', () => {
    const current = generateWebhookSecret();
    const previous = generateWebhookSecret();
    expect(current).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
    const body = JSON.stringify({ id: 'evt', type: 'ping' });
    const timestamp = Math.floor(Date.now() / 1000);
    const headers = webhookHeaders([current, previous], 'msg_1', timestamp, body);

    expect(new Webhook(current).verify(body, headers)).toEqual({ id: 'evt', type: 'ping' });
    // An integrator still on the old secret also verifies during the overlap (FR-08-041).
    expect(new Webhook(previous).verify(body, headers)).toEqual({ id: 'evt', type: 'ping' });
    expect(() => new Webhook(generateWebhookSecret()).verify(body, headers)).toThrow();
    expect(() => new Webhook(current).verify(`${body} `, headers)).toThrow();
  });
});
