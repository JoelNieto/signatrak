import { Logger } from '@nestjs/common';
import { smsAvailable, type ServerEnv } from '@signatrak/server/core';
import { PermanentDeliveryError } from './email-transport';

export interface OutgoingSms {
  to: string;
  text: string;
}

/** FR-07-040: one-time codes by SMS. */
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

/**
 * FR-07-040 via Twilio's Messages API. A 4xx other than 429 is permanent (a bad
 * number, an unreachable country); 429 and 5xx are retried by the queue.
 */
export class TwilioSmsTransport implements SmsTransport {
  constructor(
    private readonly accountSid: string,
    private readonly authToken: string,
    private readonly from: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(sms: OutgoingSms): Promise<{ providerMessageId: string | null }> {
    const response = await this.fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.accountSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          authorization: `Basic ${Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: sms.to, From: this.from, Body: sms.text }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const body = (await response.json().catch(() => ({}))) as {
      sid?: string;
      code?: number;
      message?: string;
    };
    if (!response.ok) {
      const message = `Twilio ${response.status}${body.code ? ` (${body.code})` : ''}: ${body.message ?? 'error'}`;
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        throw new PermanentDeliveryError(message);
      }
      throw new Error(message);
    }
    return { providerMessageId: body.sid ?? null };
  }
}

/** Twilio when configured (FR-07-041), otherwise the log. */
export function smsTransportFor(
  env: Pick<ServerEnv, 'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM'>,
): SmsTransport {
  if (smsAvailable(env) && env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM) {
    return new TwilioSmsTransport(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, env.TWILIO_FROM);
  }
  return new LogSmsTransport();
}
