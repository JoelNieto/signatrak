import { describe, expect, it } from 'vitest';
import {
  isAuditedDelivery,
  isSignerRequest,
  nextNotificationStatus,
  recipientDeliveryOf,
  suppresses,
} from './notification-delivery';

describe('nextNotificationStatus (FR-07-020)', () => {
  it('moves a sent email forward', () => {
    expect(nextNotificationStatus('sent', 'delayed')).toBe('delayed');
    expect(nextNotificationStatus('sent', 'delivered')).toBe('delivered');
    expect(nextNotificationStatus('delayed', 'delivered')).toBe('delivered');
    expect(nextNotificationStatus('sent', 'bounced')).toBe('bounced');
    expect(nextNotificationStatus('delayed', 'failed')).toBe('failed');
  });

  it('AC-07-07: a repeated or late event changes nothing', () => {
    expect(nextNotificationStatus('delivered', 'delivered')).toBeNull();
    expect(nextNotificationStatus('delivered', 'delayed')).toBeNull();
    expect(nextNotificationStatus('bounced', 'delivered')).toBeNull();
    expect(nextNotificationStatus('bounced', 'bounced')).toBeNull();
    expect(nextNotificationStatus('queued', 'delivered')).toBeNull();
  });

  it('a complaint after delivery still counts', () => {
    expect(nextNotificationStatus('delivered', 'complained')).toBe('complained');
    expect(nextNotificationStatus('complained', 'complained')).toBeNull();
  });
});

describe('BR-07-05, FR-07-021', () => {
  it('bounces and complaints suppress the address', () => {
    expect(suppresses('bounced')).toBe(true);
    expect(suppresses('complained')).toBe(true);
    expect(suppresses('failed')).toBe(false);
  });

  it('the sender hears about bounced requests, reminders and codes', () => {
    expect(isSignerRequest('signing_request')).toBe(true);
    expect(isSignerRequest('verification_code')).toBe(true);
    expect(isSignerRequest('recipient_signed')).toBe(false);
  });

  it('signer deliveries go on the audit trail', () => {
    expect(isAuditedDelivery('reminder', null)).toBe(true);
    expect(isAuditedDelivery('envelope_completed', 'recipient')).toBe(true);
    expect(isAuditedDelivery('envelope_completed', 'sender')).toBe(false);
    expect(isAuditedDelivery('verification_code', null)).toBe(false);
  });
});

describe('recipientDeliveryOf (FR-07-022)', () => {
  it('shows Enviado, Entregado or Rebotado', () => {
    expect(recipientDeliveryOf('queued')).toBe('sending');
    expect(recipientDeliveryOf('delayed')).toBe('sent');
    expect(recipientDeliveryOf('delivered')).toBe('delivered');
    expect(recipientDeliveryOf('complained')).toBe('bounced');
    expect(recipientDeliveryOf('failed')).toBe('bounced');
    expect(recipientDeliveryOf('dropped')).toBeNull();
  });
});
