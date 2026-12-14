import type { Transaction } from '@signatrak/server/db';

/**
 * Outgoing notifications (FRD-07). Envelope services hand these to the
 * `Notifier` inside the transaction of the change that caused them
 * (FR-07-001), so a rolled-back change never emails anyone and a committed one
 * is never lost.
 */
export type EnvelopeNotification =
  | {
      kind: 'signing_request' | 'reminder';
      envelopeId: string;
      envelopeTitle: string;
      subject: string;
      message: string | null;
      senderName: string;
      to: { recipientId: string; name: string; email: string; phone: string | null };
      /** The signer's personal link. Contains the raw access token: never log it in production. */
      signingUrl: string;
      expiresAt: Date | null;
    }
  | {
      kind: 'recipient_corrected_old_address';
      envelopeId: string;
      envelopeTitle: string;
      to: { name: string; email: string };
    }
  | {
      kind: 'voided';
      envelopeId: string;
      envelopeTitle: string;
      reason: string;
      to: { name: string; email: string };
    }
  | {
      /** FR-04-010: the one-time code. Never logged in production (BR-04-04). */
      kind: 'verification_code';
      envelopeId: string;
      envelopeTitle: string;
      channel: 'email' | 'sms';
      code: string;
      to: { recipientId?: string; name: string; email: string; phone: string | null };
    }
  | {
      /** FRD-04 "Audit events": notice to the sender that a signer finished. */
      kind: 'recipient_signed';
      envelopeId: string;
      envelopeTitle: string;
      signerName: string;
      to: { name: string; email: string };
    }
  | {
      /** FR-04-043: the envelope was declined, with the signer's reason (BR-04-10). */
      kind: 'recipient_declined';
      envelopeId: string;
      envelopeTitle: string;
      signerName: string;
      reason: string;
      to: { name: string; email: string };
      audience: 'sender' | 'recipient';
    }
  | {
      /** FR-06-043: the sealed copy is ready (sent after sealing, FRD-06 Decisions). */
      kind: 'envelope_completed';
      envelopeId: string;
      envelopeTitle: string;
      /** A recipient's id lets the email carry their link to download the copy (FR-07-031). */
      to: { name: string; email: string; recipientId?: string };
      audience: 'sender' | 'recipient';
    }
  | {
      /** FR-07-021: a request, reminder or code to a signer did not arrive. */
      kind: 'delivery_bounced';
      envelopeId: string;
      envelopeTitle: string;
      /** The address that bounced. */
      recipientEmail: string;
      to: { name: string; email: string };
      audience: 'sender';
    }
  | {
      kind: 'expired' | 'expiring_soon';
      envelopeId: string;
      envelopeTitle: string;
      expiresAt: Date | null;
      /** A signer's id lets the expiring-soon email carry their link. */
      to: { name: string; email: string; recipientId?: string };
      audience: 'sender' | 'signer';
    };

/**
 * Queues notifications in the caller's transaction (FR-07-001). Sending happens
 * later, in the notifications worker, with retries (FR-07-003).
 */
export abstract class Notifier {
  abstract enqueue(tx: Transaction, notifications: readonly EnvelopeNotification[]): Promise<void>;
}

/**
 * Runs `work` in a transaction and queues whatever it pushed to `outbox` before
 * the transaction commits (FR-07-001).
 */
export function queueingNotifications<T>(
  notifier: Notifier,
  outbox: EnvelopeNotification[],
  work: (tx: Transaction) => Promise<T>,
): (tx: Transaction) => Promise<T> {
  return async (tx) => {
    const result = await work(tx);
    if (outbox.length > 0) await notifier.enqueue(tx, outbox);
    return result;
  };
}
