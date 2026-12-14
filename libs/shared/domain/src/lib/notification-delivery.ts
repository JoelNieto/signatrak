import type { NotificationStatus } from './enums';

/** What a delivery webhook reports (FR-07-020); Resend's `email.*` events. */
export const DELIVERY_EVENTS = ['delivered', 'delayed', 'bounced', 'complained', 'failed'] as const;
export type DeliveryEvent = (typeof DELIVERY_EVENTS)[number];

/**
 * FR-07-020: the status a delivery event moves a notification to, or null when
 * it changes nothing. Events can arrive late or twice, so a status never moves
 * backwards: a delay after delivery is ignored, while a complaint after
 * delivery (the signer marked it as spam) still counts.
 */
export function nextNotificationStatus(
  current: NotificationStatus,
  event: DeliveryEvent,
): NotificationStatus | null {
  switch (event) {
    case 'delayed':
      return current === 'sent' ? 'delayed' : null;
    case 'delivered':
      return current === 'sent' || current === 'delayed' ? 'delivered' : null;
    case 'bounced':
    case 'failed':
      return current === 'sent' || current === 'delayed' ? event : null;
    case 'complained':
      return current === 'sent' || current === 'delayed' || current === 'delivered'
        ? 'complained'
        : null;
  }
}

/** BR-07-05: these statuses put the address on the suppression list. */
export function suppresses(status: NotificationStatus): boolean {
  return status === 'bounced' || status === 'complained';
}

/**
 * FR-07-021: notifications whose bounce the sender must hear about, because a
 * signer never got what they need to sign.
 */
export const SIGNER_REQUEST_KINDS = ['signing_request', 'reminder', 'verification_code'] as const;

export function isSignerRequest(kind: string): boolean {
  return (SIGNER_REQUEST_KINDS as readonly string[]).includes(kind);
}

/**
 * Notifications whose delivery goes on the envelope's audit trail as evidence
 * of when the signer was asked (FRD-07 "Events and audit").
 */
export function isAuditedDelivery(kind: string, audience: string | null): boolean {
  return (
    kind === 'signing_request' ||
    kind === 'reminder' ||
    (kind === 'envelope_completed' && audience === 'recipient')
  );
}

/** FR-07-022: what the envelope detail shows for a recipient's last request. */
export const RECIPIENT_DELIVERY_STATUSES = ['sending', 'sent', 'delivered', 'bounced'] as const;
export type RecipientDeliveryStatus = (typeof RECIPIENT_DELIVERY_STATUSES)[number];

/** FR-07-021, FR-07-022: Enviado, Entregado or Rebotado, from the notification's status. */
export function recipientDeliveryOf(status: NotificationStatus): RecipientDeliveryStatus | null {
  switch (status) {
    case 'queued':
      return 'sending';
    case 'sent':
    case 'delayed':
      return 'sent';
    case 'delivered':
      return 'delivered';
    case 'bounced':
    case 'complained':
    case 'failed':
      return 'bounced';
    case 'dropped':
      return null;
  }
}
