import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  inAppKindOf,
  notificationPreferencesOf,
  preferenceFor,
  wantsEmail,
} from './member-notifications';

describe('FR-07-050: bell items', () => {
  it('come from notices to the sender', () => {
    expect(inAppKindOf('recipient_signed', undefined)).toBe('recipient_signed');
    expect(inAppKindOf('recipient_declined', 'sender')).toBe('recipient_declined');
    expect(inAppKindOf('envelope_completed', 'sender')).toBe('envelope_completed');
    expect(inAppKindOf('delivery_bounced', 'sender')).toBe('delivery_bounced');
    expect(inAppKindOf('expiring_soon', 'sender')).toBe('expiring_soon');
    expect(inAppKindOf('expired', 'sender')).toBe('expired');
  });

  it('never come from notices to signers or Copia recipients', () => {
    expect(inAppKindOf('recipient_declined', 'recipient')).toBeNull();
    expect(inAppKindOf('envelope_completed', 'recipient')).toBeNull();
    expect(inAppKindOf('expiring_soon', 'signer')).toBeNull();
    expect(inAppKindOf('signing_request', null)).toBeNull();
    expect(inAppKindOf('voided', null)).toBeNull();
  });
});

describe('FR-07-052: email preferences', () => {
  it('are all on by default and ignore anything malformed', () => {
    expect(notificationPreferencesOf(null)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(notificationPreferencesOf({ recipientSigned: 'no', other: false })).toEqual(
      DEFAULT_NOTIFICATION_PREFERENCES,
    );
    expect(notificationPreferencesOf({ expiringSoon: false })).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      expiringSoon: false,
    });
  });

  it('cover only signed, completed and expiring soon for the sender', () => {
    expect(preferenceFor('recipient_signed', undefined)).toBe('recipientSigned');
    expect(preferenceFor('envelope_completed', 'sender')).toBe('envelopeCompleted');
    expect(preferenceFor('expiring_soon', 'sender')).toBe('expiringSoon');
    expect(preferenceFor('envelope_completed', 'recipient')).toBeNull();
    expect(preferenceFor('expiring_soon', 'signer')).toBeNull();
    for (const kind of ['delivery_bounced', 'recipient_declined', 'expired', 'voided']) {
      expect(preferenceFor(kind, 'sender')).toBeNull();
    }
  });

  it('AC-07-14 / FR-07-053: an email turned off is skipped, the rest still go', () => {
    const off = { recipientSigned: false, envelopeCompleted: false, expiringSoon: false };
    expect(wantsEmail(off, 'recipient_signed', undefined)).toBe(false);
    expect(wantsEmail(off, 'envelope_completed', 'sender')).toBe(false);
    expect(wantsEmail(off, 'envelope_completed', 'recipient')).toBe(true);
    expect(wantsEmail(off, 'delivery_bounced', 'sender')).toBe(true);
    expect(wantsEmail(off, 'expired', 'sender')).toBe(true);
  });
});
