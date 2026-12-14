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

const longDate = new Intl.DateTimeFormat('es-PA', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: BUSINESS_TIME_ZONE,
});

/** BR-07-09: "15 de diciembre de 2026, 23:59" in America/Panama, for emails. */
export function formatLongDateTime(value: Date | string): string {
  const date = new Date(value);
  const time = format(dateTime, date).slice(-5);
  return `${longDate.format(date)}, ${time}`;
}
