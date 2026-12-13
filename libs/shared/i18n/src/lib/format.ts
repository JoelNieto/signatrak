import { BUSINESS_TIME_ZONE } from '@signatrak/shared/domain';

const options = {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
} as const;
const dateTime = new Intl.DateTimeFormat('es-PA', { ...options, timeZone: BUSINESS_TIME_ZONE });
const dateTimeUtc = new Intl.DateTimeFormat('es-PA', { ...options, timeZone: 'UTC' });

function format(formatter: Intl.DateTimeFormat, value: Date | string): string {
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(value)).map((p) => [p.type, p.value]),
  );
  return `${parts['day']}/${parts['month']}/${parts['year']} ${parts['hour']}:${parts['minute']}`;
}

/** dd/mm/aaaa HH:mm in America/Panama (XR-02). */
export function formatDateTime(value: Date | string): string {
  return format(dateTime, value);
}

/** dd/mm/aaaa HH:mm in UTC, shown beside the Panama time in the audit trail (XR-02). */
export function formatDateTimeUtc(value: Date | string): string {
  return format(dateTimeUtc, value);
}
