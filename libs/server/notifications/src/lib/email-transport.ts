import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import type { ServerEnv } from '@signatrak/server/core';

export interface EmailAttachment {
  filename: string;
  content: Uint8Array;
  contentType: string;
  /** Set for images shown in the HTML (`cid:` links), such as the logo (FR-07-011). */
  contentId?: string;
}

export interface OutgoingEmail {
  /** Full From header; the transport's default address when absent. */
  from?: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: readonly EmailAttachment[];
  /** FR-07-005: the same key never delivers twice, even when a retry follows a timeout. */
  idempotencyKey?: string;
}

export interface SentEmail {
  /** The provider's id, matched later by delivery webhooks (FR-07-020). */
  providerMessageId: string | null;
}

/**
 * FR-07-004: a refusal that will never succeed (bad address, attachment the
 * provider refuses). The notification fails at once instead of retrying.
 */
export class PermanentDeliveryError extends Error {}

/**
 * Where emails go (FR-07-006): Resend in deployed environments (FRD-01
 * Decisions), Mailpit in local development when MAILPIT_URL is set, otherwise
 * the log.
 */
export interface EmailTransport {
  send(email: OutgoingEmail): Promise<SentEmail>;
}

/** Resend errors that a retry cannot fix. */
const PERMANENT_RESEND_ERRORS = new Set([
  'validation_error',
  'invalid_attachment',
  'invalid_from_address',
  'invalid_parameter',
  'missing_required_field',
]);

export class ResendTransport implements EmailTransport {
  private readonly resend: Resend;
  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.resend = new Resend(apiKey);
  }

  async send(email: OutgoingEmail): Promise<SentEmail> {
    const { data, error } = await this.resend.emails.send(
      {
        from: email.from ?? this.from,
        to: email.to,
        subject: email.subject,
        text: email.text,
        ...(email.html ? { html: email.html } : {}),
        ...(email.replyTo ? { replyTo: email.replyTo } : {}),
        ...(email.attachments?.length
          ? {
              attachments: email.attachments.map((a) => ({
                filename: a.filename,
                content: Buffer.from(a.content),
                contentType: a.contentType,
                ...(a.contentId ? { contentId: a.contentId } : {}),
              })),
            }
          : {}),
      },
      email.idempotencyKey ? { idempotencyKey: email.idempotencyKey } : undefined,
    );
    if (error) {
      const message = `Resend refused the email: ${error.name}: ${error.message}`;
      if (PERMANENT_RESEND_ERRORS.has(error.name)) throw new PermanentDeliveryError(message);
      throw new Error(message);
    }
    return { providerMessageId: data?.id ?? null };
  }
}

/** Splits `SignaTrak <no-reply@signatrak.app>` into Mailpit's name and address. */
export function parseAddress(value: string): { Name: string; Email: string } {
  const match = /^\s*"?(.*?)"?\s*<([^>]+)>\s*$/.exec(value);
  return match ? { Name: match[1] ?? '', Email: match[2] ?? value } : { Name: '', Email: value };
}

/**
 * Development only: hands the email to Mailpit's send API, so codes, links and
 * the HTML can be read at http://localhost:8025 like real mail.
 */
export class MailpitTransport implements EmailTransport {
  constructor(
    private readonly baseUrl: string,
    private readonly from: string,
  ) {}

  async send(email: OutgoingEmail): Promise<SentEmail> {
    const res = await fetch(new URL('/api/v1/send', this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: parseAddress(email.from ?? this.from),
        To: [{ Email: email.to }],
        ...(email.replyTo ? { ReplyTo: [{ Email: email.replyTo }] } : {}),
        Subject: email.subject,
        Text: email.text,
        ...(email.html ? { HTML: email.html } : {}),
        ...(email.attachments?.length
          ? {
              Attachments: email.attachments.map((a) => ({
                Filename: a.filename,
                ContentType: a.contentType,
                Content: Buffer.from(a.content).toString('base64'),
                ...(a.contentId ? { ContentID: a.contentId } : {}),
              })),
            }
          : {}),
      }),
    });
    if (!res.ok) throw new Error(`Mailpit refused the email: ${res.status} ${await res.text()}`);
    const body = (await res.json().catch(() => ({}))) as { ID?: string };
    return { providerMessageId: body.ID ?? null };
  }
}

/** Development only: prints the text part, codes and links included, so flows can be tried locally. */
export class LogTransport implements EmailTransport {
  readonly sent: OutgoingEmail[] = [];
  private readonly logger = new Logger('Email');
  async send(email: OutgoingEmail): Promise<SentEmail> {
    this.sent.push(email);
    this.logger.log(`to=${email.to} subject="${email.subject}"\n${email.text}`);
    return { providerMessageId: null };
  }
}

export function emailTransportFor(env: ServerEnv): EmailTransport {
  if (env.RESEND_API_KEY) return new ResendTransport(env.RESEND_API_KEY, env.EMAIL_FROM);
  if (env.NODE_ENV === 'production') throw new Error('RESEND_API_KEY is not configured');
  if (env.MAILPIT_URL) return new MailpitTransport(env.MAILPIT_URL, env.EMAIL_FROM);
  return new LogTransport();
}
