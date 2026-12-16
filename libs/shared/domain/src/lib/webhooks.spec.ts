import { describe, expect, it } from 'vitest';
import {
  isPrivateAddress,
  nextWebhookAttempt,
  shouldDisableWebhook,
  webhookUrlProblem,
  webhookWants,
  WEBHOOK_EVENT_FOR_AUDIT,
  WEBHOOK_EVENTS,
} from './webhooks';

const at = new Date('2026-12-16T12:00:00Z');
const later = (d: Date | null) => (d ? (d.getTime() - at.getTime()) / 1000 : null);

describe('FR-08-044: retry schedule', () => {
  it('retries at 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h and 48 h, then stops', () => {
    const waits = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => later(nextWebhookAttempt(n, at)));
    expect(waits).toEqual([60, 300, 1800, 7200, 21600, 43200, 86400, 172800, null]);
    // About four days in all.
    expect((60 + 300 + 1800 + 7200 + 21600 + 43200 + 86400 + 172800) / 86400).toBeCloseTo(3.86, 1);
  });
});

describe('FR-08-045: auto-disable', () => {
  it('disables after three days without a success', () => {
    expect(shouldDisableWebhook(null, at)).toBe(false);
    expect(shouldDisableWebhook(new Date(at.getTime() - 71 * 3600_000), at)).toBe(false);
    expect(shouldDisableWebhook(new Date(at.getTime() - 72 * 3600_000), at)).toBe(true);
  });
});

describe('FR-08-040: subscription filters', () => {
  it('matches events (empty = all) and modes; ping always', () => {
    const sub = { events: ['envelope.completed'], modes: ['live'] };
    expect(webhookWants(sub, 'envelope.completed', true)).toBe(true);
    expect(webhookWants(sub, 'envelope.completed', false)).toBe(false);
    expect(webhookWants(sub, 'envelope.sent', true)).toBe(false);
    expect(webhookWants({ events: [], modes: ['test', 'live'] }, 'envelope.sent', false)).toBe(
      true,
    );
    expect(webhookWants({ events: [], modes: [] }, 'ping', true)).toBe(true);
  });

  it('maps audit events onto the FRD-08 event list', () => {
    for (const event of Object.values(WEBHOOK_EVENT_FOR_AUDIT)) {
      expect(WEBHOOK_EVENTS).toContain(event);
    }
    expect(WEBHOOK_EVENT_FOR_AUDIT['envelope.sealed']).toBe('envelope.completed');
    expect(WEBHOOK_EVENT_FOR_AUDIT['envelope.completed']).toBeUndefined();
  });
});

describe('BR-08-07: addresses and URLs', () => {
  it.each([
    ['127.0.0.1', true],
    ['10.1.2.3', true],
    ['172.16.0.1', true],
    ['172.32.0.1', false],
    ['192.168.1.1', true],
    ['169.254.169.254', true],
    ['100.64.0.1', true],
    ['0.0.0.0', true],
    ['224.0.0.1', true],
    ['8.8.8.8', false],
    ['::1', true],
    ['fe80::1', true],
    ['fd00::1', true],
    ['::ffff:10.0.0.1', true],
    ['::ffff:8.8.8.8', false],
    ['2606:4700::1111', false],
    ['not-an-ip', true],
  ])('isPrivateAddress(%s) is %s', (ip, expected) => {
    expect(isPrivateAddress(ip)).toBe(expected);
  });

  it.each([
    ['https://hooks.example.com/signatrak', null],
    ['http://hooks.example.com/signatrak', 'webhookUrlNotHttps'],
    ['https://user:pw@hooks.example.com', 'webhookUrlCredentials'],
    ['https://localhost:8443/x', 'webhookUrlPrivate'],
    ['https://10.0.0.5/x', 'webhookUrlPrivate'],
    ['https://[::1]/x', 'webhookUrlPrivate'],
    ['https://intranet/x', 'webhookUrlPrivate'],
    ['https://8.8.8.8/x', null],
    ['nope', 'webhookUrlInvalid'],
  ])('FR-08-040: %s → %s', (url, problem) => {
    expect(webhookUrlProblem(url)).toBe(problem);
  });
});
