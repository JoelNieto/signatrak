/**
 * FRD-08 "Webhooks" rules that need no database or network: the event list,
 * which audit events become which webhook events, the retry schedule, when a
 * subscription is disabled, and which URLs and addresses are refused.
 */

/** FRD-08 "Events", in the order the docs list them. */
export const WEBHOOK_EVENTS = [
  'envelope.created',
  'envelope.sent',
  'recipient.notified',
  'recipient.corrected',
  'recipient.viewed',
  'recipient.signed',
  'recipient.declined',
  'recipient.email_bounced',
  'envelope.completed',
  'envelope.voided',
  'envelope.expired',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** `ping` is only sent by the test button or `POST /v1/webhooks/{id}/test`. */
export type WebhookEventType = WebhookEvent | 'ping';

export const isWebhookEvent = (value: string): value is WebhookEvent =>
  (WEBHOOK_EVENTS as readonly string[]).includes(value);

/**
 * Audit events (FRD-03, FRD-04, FRD-06, FRD-07) that fire a webhook. The audit
 * `envelope.created` is written at send, so drafts fire `envelope.created`
 * from the envelope insert instead; `envelope.completed` waits for the seal
 * so the sealed files can be downloaded when it arrives. Mirrored by the
 * database trigger in migration 0013.
 */
export const WEBHOOK_EVENT_FOR_AUDIT: Readonly<Record<string, WebhookEvent>> = {
  'envelope.sent': 'envelope.sent',
  'recipient.notified': 'recipient.notified',
  'recipient.corrected': 'recipient.corrected',
  'recipient.viewed': 'recipient.viewed',
  'recipient.signed': 'recipient.signed',
  'recipient.declined': 'recipient.declined',
  'recipient.email_bounced': 'recipient.email_bounced',
  'envelope.sealed': 'envelope.completed',
  'envelope.voided': 'envelope.voided',
  'envelope.expired': 'envelope.expired',
};

export const WEBHOOK_MODES = ['test', 'live'] as const;
export type WebhookMode = (typeof WEBHOOK_MODES)[number];

/** FR-08-040 */
export const WEBHOOK_SUBSCRIPTIONS_PER_ORGANIZATION = 10;
export const WEBHOOK_DESCRIPTION_MAX = 120;
export const WEBHOOK_URL_MAX = 2000;

/** FR-08-044: a 2xx within 10 seconds is success. */
export const WEBHOOK_TIMEOUT_MS = 10_000;

/** FR-08-044: waits before each retry: 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h, 48 h. */
export const WEBHOOK_RETRY_DELAYS_SECONDS = [
  60, 300, 1_800, 7_200, 21_600, 43_200, 86_400, 172_800,
] as const;

/** FR-08-045: three days without a single success disables the subscription. */
export const WEBHOOK_DISABLE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

/** FR-08-041: the old secret keeps signing for 24 hours after a rotation. */
export const WEBHOOK_SECRET_OVERLAP_MS = 24 * 60 * 60 * 1000;

/** FR-08-046: the delivery log keeps 30 days. */
export const WEBHOOK_DELIVERY_RETENTION_DAYS = 30;

/**
 * FR-08-044: when to try again after `attempts` failed tries, or null when
 * every retry is spent (the first try plus eight retries).
 */
export function nextWebhookAttempt(attempts: number, now: Date): Date | null {
  const delay = WEBHOOK_RETRY_DELAYS_SECONDS[attempts - 1];
  return delay === undefined ? null : new Date(now.getTime() + delay * 1000);
}

/** FR-08-045 */
export function shouldDisableWebhook(failingSince: Date | null, now: Date): boolean {
  return (
    failingSince !== null && now.getTime() - failingSince.getTime() >= WEBHOOK_DISABLE_AFTER_MS
  );
}

/** A subscription's event list matches an event; an empty list means every event. */
export function webhookWants(
  subscription: { events: readonly string[]; modes: readonly string[] },
  type: WebhookEventType,
  livemode: boolean,
): boolean {
  if (type === 'ping') return true;
  const mode: WebhookMode = livemode ? 'live' : 'test';
  if (!subscription.modes.includes(mode)) return false;
  return subscription.events.length === 0 || subscription.events.includes(type);
}

/** Parsed IPv4 as four numbers, or null. */
function ipv4(address: string): [number, number, number, number] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return null;
  const parts = m.slice(1).map(Number) as [number, number, number, number];
  return parts.every((n) => n <= 255) ? parts : null;
}

/**
 * BR-08-07: loopback, private, link-local, carrier-grade NAT, multicast,
 * reserved and unspecified addresses, in IPv4 and IPv6 (with IPv4-mapped
 * IPv6). Anything unparseable counts as private.
 */
export function isPrivateAddress(address: string): boolean {
  const v4 = ipv4(address);
  if (v4) {
    const [a, b] = v4;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && v4[2] === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v6 = address.toLowerCase().replace(/^\[|\]$/g, '');
  if (!v6.includes(':')) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (v6 === '::' || v6 === '::1') return true;
  const first = parseInt(v6.split(':')[0] || '0', 16);
  return (
    Number.isNaN(first) ||
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xff00) === 0xff00 || // ff00::/8 multicast
    (first === 0x2001 && parseInt(v6.split(':')[1] || '0', 16) === 0xdb8) // documentation
  );
}

export type WebhookUrlProblem =
  'webhookUrlInvalid' | 'webhookUrlNotHttps' | 'webhookUrlPrivate' | 'webhookUrlCredentials';

/**
 * FR-08-040: HTTPS only, no user name or password, and no host that is
 * itself a private address or obviously local. Names are resolved and checked
 * again before every delivery (BR-08-07).
 */
export function webhookUrlProblem(value: string): WebhookUrlProblem | null {
  if (value.length > WEBHOOK_URL_MAX) return 'webhookUrlInvalid';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'webhookUrlInvalid';
  }
  if (url.protocol !== 'https:') return 'webhookUrlNotHttps';
  if (url.username || url.password) return 'webhookUrlCredentials';
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return 'webhookUrlInvalid';
  if (ipv4(host) || host.includes(':')) return isPrivateAddress(host) ? 'webhookUrlPrivate' : null;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    !host.includes('.')
  ) {
    return 'webhookUrlPrivate';
  }
  return null;
}
