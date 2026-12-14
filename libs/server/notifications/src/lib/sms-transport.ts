import { Logger } from '@nestjs/common';

export interface OutgoingSms {
  to: string;
  text: string;
}

/** FR-07-040: one-time codes by SMS. The Twilio transport comes with the SMS work (FRD-07 PR 3). */
export interface SmsTransport {
  send(sms: OutgoingSms): Promise<{ providerMessageId: string | null }>;
}

/**
 * Logs the SMS. Outside production the text (with the code) is shown so the
 * ceremony can be tried locally; in production the code is never logged (BR-04-04).
 */
export class LogSmsTransport implements SmsTransport {
  readonly sent: OutgoingSms[] = [];
  private readonly logger = new Logger('Sms');
  constructor(private readonly showText = process.env['NODE_ENV'] !== 'production') {}

  async send(sms: OutgoingSms): Promise<{ providerMessageId: string | null }> {
    this.sent.push(sms);
    this.logger.log(`sms → ${sms.to}${this.showText ? `: ${sms.text}` : ''}`);
    return { providerMessageId: null };
  }
}
