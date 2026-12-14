import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import type { ServerEnv } from '@signatrak/server/core';
import { translate, type MessageKey, type MessageParams } from '@signatrak/shared/i18n';

/** FRD-01 "Events and audit": every email the account flows send. */
export type AccountEmailKind =
  'verify' | 'existing' | 'reset' | 'passwordChanged' | 'locked' | 'mfaChanged';

export interface AccountEmail {
  kind: AccountEmailKind;
  to: { name: string; email: string };
  params: MessageParams;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
}

/** Where account emails go: Resend in production (FRD-01 Decisions), the log in development. */
export interface EmailTransport {
  send(email: OutgoingEmail): Promise<void>;
}

export class ResendTransport implements EmailTransport {
  private readonly resend: Resend;
  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.resend = new Resend(apiKey);
  }

  async send(email: OutgoingEmail): Promise<void> {
    const { error } = await this.resend.emails.send({ from: this.from, ...email });
    if (error) throw new Error(`Resend refused the email: ${error.name}: ${error.message}`);
  }
}

/** Development only: prints the email, codes and links included, so flows can be tried locally. */
export class LogTransport implements EmailTransport {
  readonly sent: OutgoingEmail[] = [];
  private readonly logger = new Logger('AccountEmails');
  async send(email: OutgoingEmail): Promise<void> {
    this.sent.push(email);
    this.logger.log(`to=${email.to} subject="${email.subject}"\n${email.text}`);
  }
}

export function emailTransportFor(env: ServerEnv): EmailTransport {
  if (env.RESEND_API_KEY) return new ResendTransport(env.RESEND_API_KEY, env.EMAIL_FROM);
  if (env.NODE_ENV === 'production') throw new Error('RESEND_API_KEY is not configured');
  return new LogTransport();
}

/** Renders account emails in Spanish (XR-01); members are addressed as tú. */
export class AccountEmails {
  constructor(private readonly transport: EmailTransport) {}

  async send(email: AccountEmail): Promise<void> {
    const params = { nombre: email.to.name, ...email.params };
    const subject = translate(`email.account.${email.kind}.subject` as MessageKey, params);
    const body = translate(`email.account.${email.kind}.body` as MessageKey, params);
    await this.transport.send({
      to: email.to.email,
      subject,
      text: `${body}\n\n${translate('email.account.signature')}`,
    });
  }
}
