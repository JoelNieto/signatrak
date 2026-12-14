import { LIMITS } from './limits';

/* ───────────── SMS codes (FR-07-040, BR-07-07) ───────────── */

const GSM_BASIC =
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXTENDED = '^{}\\[~]|€\f';

/** Length in GSM 7-bit characters, or null when the text needs Unicode (UCS-2). */
export function gsmLength(text: string): number | null {
  let length = 0;
  for (const ch of text) {
    if (GSM_BASIC.includes(ch)) length += 1;
    else if (GSM_EXTENDED.includes(ch)) length += 2;
    else return null;
  }
  return length;
}

/** FR-07-040: the code goes as one segment of at most 160 GSM characters. */
export function fitsOneSmsSegment(text: string): boolean {
  const length = gsmLength(text);
  return length !== null && length <= 160;
}

export type SmsCodeBlock =
  | { reason: 'codeHourlyLimit'; retryAfterMs: number }
  | { reason: 'smsDailyLimit'; retryAfterMs: number };

/**
 * BR-07-07: at most 3 SMS codes per recipient per hour and 50 per organization
 * per day. `recipientSentAt` and `organizationSentAt` hold when earlier SMS
 * codes were sent.
 */
export function smsCodeBlock(
  recipientSentAt: readonly Date[],
  organizationSentAt: readonly Date[],
  now: Date = new Date(),
): SmsCodeBlock | null {
  const t = now.getTime();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  const within = (dates: readonly Date[], ms: number) =>
    dates
      .map((d) => d.getTime())
      .filter((s) => t - s < ms)
      .sort((a, b) => a - b);
  const recipient = within(recipientSentAt, hour);
  if (recipient.length >= LIMITS.smsCodesPerRecipientPerHour) {
    const oldest = recipient[recipient.length - LIMITS.smsCodesPerRecipientPerHour];
    return { reason: 'codeHourlyLimit', retryAfterMs: oldest + hour - t };
  }
  const organization = within(organizationSentAt, day);
  if (organization.length >= LIMITS.smsCodesPerOrganizationPerDay) {
    const oldest = organization[organization.length - LIMITS.smsCodesPerOrganizationPerDay];
    return { reason: 'smsDailyLimit', retryAfterMs: oldest + day - t };
  }
  return null;
}
