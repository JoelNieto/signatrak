import { Injectable, Logger } from '@nestjs/common';

/**
 * Outgoing notifications (FRD-07, not yet specified). Envelope services queue
 * these and dispatch them only after their transaction commits, so a rolled-back
 * change never emails anyone.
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
      to: { name: string; email: string; phone: string | null };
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
      to: { name: string; email: string };
      audience: 'sender' | 'recipient';
    }
  | {
      kind: 'expired' | 'expiring_soon';
      envelopeId: string;
      envelopeTitle: string;
      to: { name: string; email: string };
      audience: 'sender' | 'signer';
    };

export abstract class Notifier {
  abstract send(notifications: readonly EnvelopeNotification[]): Promise<void>;
}

/**
 * Stand-in until FRD-07: logs each notification. Outside production it also
 * logs signing links and one-time codes, so a developer can go through the
 * signer ceremony locally. In production neither is ever logged (BR-04-04).
 */
@Injectable()
export class LoggingNotifier extends Notifier {
  private readonly logger = new Logger('Notifier');
  constructor(private readonly showLinks = process.env['NODE_ENV'] !== 'production') {
    super();
  }

  async send(notifications: readonly EnvelopeNotification[]): Promise<void> {
    for (const n of notifications) {
      const link = 'signingUrl' in n && this.showLinks ? ` ${n.signingUrl}` : '';
      const code = n.kind === 'verification_code' && this.showLinks ? ` código ${n.code}` : '';
      const to = n.kind === 'verification_code' && n.channel === 'sms' ? n.to.phone : n.to.email;
      this.logger.log(`${n.kind} → ${to} (${n.envelopeTitle})${link}${code}`);
    }
  }
}
