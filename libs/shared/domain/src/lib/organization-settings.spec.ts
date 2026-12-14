import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ORGANIZATION_SETTINGS,
  envelopeDefaultsFrom,
  readOrganizationSettings,
  validateOrganizationSettings,
} from './organization-settings';

describe('organization settings', () => {
  it('FRD-02 data model: missing or malformed keys fall back to the FRD-03 defaults', () => {
    expect(readOrganizationSettings({})).toEqual(DEFAULT_ORGANIZATION_SETTINGS);
    expect(readOrganizationSettings(null)).toEqual(DEFAULT_ORGANIZATION_SETTINGS);
    expect(readOrganizationSettings({ defaultExpiryDays: 500, remindersEnabled: 'yes' })).toEqual(
      DEFAULT_ORGANIZATION_SETTINGS,
    );
    expect(DEFAULT_ORGANIZATION_SETTINGS).toEqual({
      defaultExpiryDays: 30,
      remindersEnabled: true,
      reminderIntervalDays: 3,
      requireTwoFactor: false,
    });
  });

  it('FR-02-021: expiry 1 to 120 days, reminders every 1 to 14 days', () => {
    expect(validateOrganizationSettings({ defaultExpiryDays: 1 })).toBeNull();
    expect(validateOrganizationSettings({ defaultExpiryDays: 120 })).toBeNull();
    expect(validateOrganizationSettings({ defaultExpiryDays: 0 })?.reason).toBe('expiryDaysRange');
    expect(validateOrganizationSettings({ defaultExpiryDays: 2.5 })?.reason).toBe(
      'expiryDaysRange',
    );
    expect(validateOrganizationSettings({ reminderIntervalDays: 14 })).toBeNull();
    expect(validateOrganizationSettings({ reminderIntervalDays: 15 })?.reason).toBe(
      'reminderIntervalRange',
    );
  });

  it('AC-02-09 / BR-02-08: a new envelope starts from the organization defaults', () => {
    const settings = readOrganizationSettings({ defaultExpiryDays: 15, remindersEnabled: false });
    expect(envelopeDefaultsFrom(settings)).toEqual({
      expiryDays: 15,
      reminderEnabled: false,
      reminderIntervalDays: 3,
    });
  });
});
