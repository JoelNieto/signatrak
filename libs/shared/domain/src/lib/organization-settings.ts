import { LIMITS } from './limits';

/** FRD-02 "Data model": the typed shape of `organizations.settings`. */
export interface OrganizationSettings {
  /** FR-02-021, FR-03-031 */
  defaultExpiryDays: number;
  /** FR-02-021, FR-03-032 */
  remindersEnabled: boolean;
  reminderIntervalDays: number;
  /** FR-02-022, FR-01-023 */
  requireTwoFactor: boolean;
}

export const DEFAULT_ORGANIZATION_SETTINGS: Readonly<OrganizationSettings> = {
  defaultExpiryDays: LIMITS.defaultExpiryDays,
  remindersEnabled: true,
  reminderIntervalDays: LIMITS.defaultReminderIntervalDays,
  requireTwoFactor: false,
};

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function expiryOk(v: unknown): v is number {
  return isInt(v, LIMITS.minExpiryDays, LIMITS.maxExpiryDays);
}

function intervalOk(v: unknown): v is number {
  return isInt(v, LIMITS.minReminderIntervalDays, LIMITS.maxOrganizationReminderIntervalDays);
}

/**
 * Reads the stored JSON; a missing or malformed key falls back to the FRD-03
 * default (FRD-02 "Data model"), so older rows keep working.
 */
export function readOrganizationSettings(raw: unknown): OrganizationSettings {
  const s = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_ORGANIZATION_SETTINGS;
  return {
    defaultExpiryDays: expiryOk(s['defaultExpiryDays'])
      ? s['defaultExpiryDays']
      : d.defaultExpiryDays,
    remindersEnabled:
      typeof s['remindersEnabled'] === 'boolean' ? s['remindersEnabled'] : d.remindersEnabled,
    reminderIntervalDays: intervalOk(s['reminderIntervalDays'])
      ? s['reminderIntervalDays']
      : d.reminderIntervalDays,
    requireTwoFactor:
      typeof s['requireTwoFactor'] === 'boolean' ? s['requireTwoFactor'] : d.requireTwoFactor,
  };
}

export type SettingsViolation =
  | { reason: 'expiryDaysRange'; params: { min: number; max: number } }
  | { reason: 'reminderIntervalRange'; params: { min: number; max: number } };

/** FR-02-021: the ranges a new organization default must fall in. */
export function validateOrganizationSettings(
  patch: Partial<OrganizationSettings>,
): SettingsViolation | null {
  if (patch.defaultExpiryDays !== undefined && !expiryOk(patch.defaultExpiryDays)) {
    return {
      reason: 'expiryDaysRange',
      params: { min: LIMITS.minExpiryDays, max: LIMITS.maxExpiryDays },
    };
  }
  if (patch.reminderIntervalDays !== undefined && !intervalOk(patch.reminderIntervalDays)) {
    return {
      reason: 'reminderIntervalRange',
      params: {
        min: LIMITS.minReminderIntervalDays,
        max: LIMITS.maxOrganizationReminderIntervalDays,
      },
    };
  }
  return null;
}

/** BR-02-08: what a new envelope starts from. */
export function envelopeDefaultsFrom(settings: OrganizationSettings) {
  return {
    expiryDays: settings.defaultExpiryDays,
    reminderEnabled: settings.remindersEnabled,
    reminderIntervalDays: settings.reminderIntervalDays,
  };
}
