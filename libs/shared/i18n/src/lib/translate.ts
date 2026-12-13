import esPA from './messages/es-PA.json';

/** The MVP ships es-PA only (XR-01); other locales are added as files beside it. */
export const DEFAULT_LOCALE = 'es-PA';
export type Locale = typeof DEFAULT_LOCALE;

export type MessageKey = keyof typeof esPA;
export type MessageParams = Record<string, string | number>;

const catalogs: Record<Locale, Record<MessageKey, string>> = {
  'es-PA': esPA,
};

/**
 * Looks up a message and fills `{placeholders}`. Unknown placeholders are left
 * as-is so a missing parameter is visible instead of silently blank.
 */
export function translate(
  key: MessageKey,
  params?: MessageParams,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const template = catalogs[locale][key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function isMessageKey(key: string, locale: Locale = DEFAULT_LOCALE): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(catalogs[locale], key);
}
