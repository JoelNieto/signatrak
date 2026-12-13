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
 * logs signing links, so a developer can open the signer ceremony locally.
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
      this.logger.log(`${n.kind} → ${n.to.email} (${n.envelopeTitle})${link}`);
    }
  }
}
