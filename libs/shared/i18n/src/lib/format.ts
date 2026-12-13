import { BUSINESS_TIME_ZONE } from '@signatrak/shared/domain';

const dateTime = new Intl.DateTimeFormat('es-PA', {
  timeZone: BUSINESS_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** dd/mm/aaaa HH:mm in America/Panama (XR-02). */
export function formatDateTime(value: Date | string): string {
  const parts = Object.fromEntries(
    dateTime.formatToParts(new Date(value)).map((p) => [p.type, p.value]),
  );
  return `${parts['day']}/${parts['month']}/${parts['year']} ${parts['hour']}:${parts['minute']}`;
}
