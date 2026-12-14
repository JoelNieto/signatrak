import type { EnvelopeNotification } from '@signatrak/server/core';
import { LIMITS } from '@signatrak/shared/domain';
import { formatLongDateTime, translate, type MessageKey } from '@signatrak/shared/i18n';
import type { EmailContent } from './email-layout';

/** What an envelope email needs beyond the notification itself, read at send time (BR-07-06). */
export interface EnvelopeEmailContext {
  organizationName: string;
  senderName: string;
  appOrigin: string;
  /** The recipient's own link, rebuilt when sent; null for the sender's emails. */
  recipientLink: string | null;
  /** FR-07-030: the sealed PDF travels as an attachment. */
  attached?: boolean;
}

export interface EnvelopeEmail {
  content: EmailContent;
  /**
   * Signer-facing: organization branding (FR-07-011), and sent as
   * "{Remitente} vía SignaTrak" with Reply-To the sender (FR-07-017).
   * Member-facing emails use the SignaTrak layout (FR-07-012).
   */
  toSigner: boolean;
}

const t = (key: string, params?: Record<string, string | number>) =>
  translate(key as MessageKey, params);

/** FR-07-010: every envelope email, in Spanish; signers as usted, members as tú (XR-01). */
export function envelopeEmail(n: EnvelopeNotification, ctx: EnvelopeEmailContext): EnvelopeEmail {
  const params = {
    titulo: n.envelopeTitle,
    organizacion: ctx.organizationName,
    remitente: ctx.senderName,
    nombre: n.to.name,
  };
  const envelopeUrl = `${ctx.appOrigin.replace(/\/$/, '')}/sobres/${n.envelopeId}`;
  const signerFooter = [t('email.footer.signer', params), t('email.footer.signerUnexpected')];
  const memberFooter = [t('email.footer.member', params)];
  const greeting = t('email.greeting', params);
  const signerButton = (label: string, url: string | null) =>
    url ? { label, url, hint: t('email.buttonHint') } : undefined;
  const memberButton = (label: string) => ({
    label,
    url: envelopeUrl,
    hint: t('email.buttonHint.member'),
  });
  const signer = (content: Omit<EmailContent, 'footer' | 'greeting'>): EnvelopeEmail => ({
    toSigner: true,
    content: { greeting, ...content, footer: signerFooter },
  });
  const member = (content: Omit<EmailContent, 'footer' | 'greeting'>): EnvelopeEmail => ({
    toSigner: false,
    content: { greeting, ...content, footer: memberFooter },
  });

  switch (n.kind) {
    case 'signing_request':
    case 'reminder': {
      const paragraphs = [
        t(
          n.kind === 'reminder'
            ? 'email.envelope.reminder.lead'
            : 'email.envelope.signingRequest.lead',
          params,
        ),
      ];
      if (n.expiresAt) {
        paragraphs.push(
          t('email.envelope.signingRequest.expiry', { fecha: formatLongDateTime(n.expiresAt) }),
        );
      }
      return signer({
        subject:
          n.kind === 'reminder'
            ? t('email.envelope.reminder.subject', { asunto: n.subject })
            : n.subject,
        preheader: t(
          n.kind === 'reminder'
            ? 'email.envelope.reminder.preheader'
            : 'email.envelope.signingRequest.preheader',
          params,
        ),
        paragraphs,
        // FR-07-014: the sender's message, escaped by the layout.
        ...(n.message
          ? {
              quote: {
                label: t('email.envelope.signingRequest.messageLabel', params),
                text: n.message,
              },
            }
          : {}),
        button: signerButton(t('email.envelope.signingRequest.button'), n.signingUrl),
      });
    }
    case 'verification_code':
      return signer({
        subject: t('email.envelope.code.subject', params),
        preheader: t('email.envelope.code.preheader'),
        paragraphs: [t('email.envelope.code.lead', params)],
        code: n.code,
        afterCode: [
          t('email.envelope.code.expiry', {
            minutos: Math.round(LIMITS.verificationCodeTtlMs / 60_000),
          }),
        ],
      });
    case 'recipient_corrected_old_address':
      return signer({
        subject: t('email.envelope.corrected.subject', params),
        preheader: t('email.envelope.corrected.preheader'),
        paragraphs: [t('email.envelope.corrected.lead', params)],
      });
    case 'voided':
      return signer({
        subject: t('email.envelope.voided.subject', params),
        preheader: t('email.envelope.voided.preheader'),
        paragraphs: [t('email.envelope.voided.lead', params)],
        quote: { label: t('email.reason'), text: n.reason },
      });
    case 'recipient_signed':
      return member({
        subject: t('email.envelope.signed.subject', { ...params, firmante: n.signerName }),
        preheader: t('email.envelope.signed.preheader'),
        paragraphs: [t('email.envelope.signed.lead', { ...params, firmante: n.signerName })],
        button: memberButton(t('email.envelope.viewButton')),
      });
    case 'recipient_declined': {
      const p = { ...params, firmante: n.signerName };
      const reason = { label: t('email.reason'), text: n.reason };
      return n.audience === 'sender'
        ? member({
            subject: t('email.envelope.declined.sender.subject', p),
            preheader: t('email.envelope.declined.sender.preheader'),
            paragraphs: [t('email.envelope.declined.sender.lead', p)],
            quote: reason,
            button: memberButton(t('email.envelope.viewButton')),
          })
        : signer({
            subject: t('email.envelope.declined.recipient.subject', p),
            preheader: t('email.envelope.declined.recipient.preheader'),
            paragraphs: [t('email.envelope.declined.recipient.lead', p)],
            quote: reason,
          });
    }
    case 'envelope_completed':
      return n.audience === 'sender'
        ? member({
            subject: t('email.envelope.completed.subject', params),
            preheader: t('email.envelope.completed.sender.preheader'),
            paragraphs: [t('email.envelope.completed.sender.lead', params)],
            button: memberButton(t('email.envelope.completed.sender.button')),
          })
        : signer({
            subject: t('email.envelope.completed.subject', params),
            preheader: t('email.envelope.completed.recipient.preheader'),
            paragraphs: [
              t('email.envelope.completed.recipient.lead', params),
              t(
                ctx.attached
                  ? 'email.envelope.completed.recipient.attached'
                  : 'email.envelope.completed.recipient.link',
              ),
            ],
            button: signerButton(t('email.envelope.completed.recipient.button'), ctx.recipientLink),
          });
    case 'expiring_soon': {
      const p = { ...params, fecha: n.expiresAt ? formatLongDateTime(n.expiresAt) : '' };
      return n.audience === 'sender'
        ? member({
            subject: t('email.envelope.expiringSoon.sender.subject', p),
            preheader: t('email.envelope.expiringSoon.sender.preheader'),
            paragraphs: [t('email.envelope.expiringSoon.sender.lead', p)],
            button: memberButton(t('email.envelope.viewButton')),
          })
        : signer({
            subject: t('email.envelope.expiringSoon.signer.subject', p),
            preheader: t('email.envelope.expiringSoon.signer.preheader'),
            paragraphs: [t('email.envelope.expiringSoon.signer.lead', p)],
            button: signerButton(t('email.envelope.signingRequest.button'), ctx.recipientLink),
          });
    }
    case 'delivery_bounced': {
      const p = { ...params, correo: n.recipientEmail };
      return member({
        subject: t('email.envelope.bounced.subject', p),
        preheader: t('email.envelope.bounced.preheader'),
        paragraphs: [t('email.envelope.bounced.lead', p)],
        button: memberButton(t('email.envelope.bounced.button')),
      });
    }
    case 'expired':
      return n.audience === 'sender'
        ? member({
            subject: t('email.envelope.expired.subject', params),
            preheader: t('email.envelope.expired.sender.preheader'),
            paragraphs: [t('email.envelope.expired.sender.lead', params)],
            button: memberButton(t('email.envelope.viewButton')),
          })
        : signer({
            subject: t('email.envelope.expired.subject', params),
            preheader: t('email.envelope.expired.signer.preheader'),
            paragraphs: [t('email.envelope.expired.signer.lead', params)],
          });
  }
}

/** BR-07-01, FR-07-017: "{Remitente} vía SignaTrak <notificaciones@…>", safe as a header value. */
export function signerFromHeader(senderName: string, address: string): string {
  const name = t('email.fromName', { remitente: senderName })
    .replace(/[\r\n"<>\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `"${name}" <${address}>`;
}
