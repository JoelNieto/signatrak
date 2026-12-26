import type { EnvelopeNotification } from '@signatrak/server/core';
import { EMAIL_COLOURS, renderEmail, type EmailImage } from './email-layout';
import type { EmailSample } from './email-preview';
import { envelopeEmail } from './envelope-emails';

/** `kind`, or `kind.audience` for kinds with one version per audience. */
type SampleId<N extends EnvelopeNotification = EnvelopeNotification> = N extends {
  audience: infer A extends string;
}
  ? `${N['kind']}.${A}`
  : N['kind'];

/** FR-07-016: a kind added to `EnvelopeNotification` without a sample does not compile. */
function notifications(origin: string): Record<SampleId, EnvelopeNotification> {
  const base = { envelopeId: 'ejemplo', envelopeTitle: 'Contrato de arriendo' };
  const ana = { name: 'Ana Pérez', email: 'ana@ejemplo.com' };
  const luis = { name: 'Luis Gómez', email: 'luis@ejemplo.com' };
  const expiresAt = new Date('2026-12-16T04:59:00Z');
  const request = {
    ...base,
    subject: 'Por favor firme: Contrato de arriendo',
    message: 'Buenos días, Luis:\n\nEste es el contrato que conversamos. <Gracias>',
    senderName: ana.name,
    to: { ...luis, recipientId: 'ejemplo', phone: null },
    signingUrl: `${origin}/firmar/ejemplo`,
    expiresAt,
  };
  const reason = 'El monto del canon no es el acordado.';
  const declined = { ...base, kind: 'recipient_declined', signerName: luis.name, reason } as const;
  const completed = { ...base, kind: 'envelope_completed' } as const;
  return {
    signing_request: { ...request, kind: 'signing_request' },
    reminder: { ...request, kind: 'reminder' },
    verification_code: {
      ...base,
      kind: 'verification_code',
      channel: 'email',
      code: '482913',
      to: { ...luis, phone: null },
    },
    recipient_corrected_old_address: {
      ...base,
      kind: 'recipient_corrected_old_address',
      to: luis,
    },
    voided: { ...base, kind: 'voided', reason, to: luis },
    recipient_signed: { ...base, kind: 'recipient_signed', signerName: luis.name, to: ana },
    'recipient_declined.sender': { ...declined, to: ana, audience: 'sender' },
    'recipient_declined.recipient': { ...declined, to: luis, audience: 'recipient' },
    'envelope_completed.sender': { ...completed, to: ana, audience: 'sender' },
    'envelope_completed.recipient': { ...completed, to: luis, audience: 'recipient' },
    'delivery_bounced.sender': {
      ...base,
      kind: 'delivery_bounced',
      recipientEmail: luis.email,
      to: ana,
      audience: 'sender',
    },
    'expiring_soon.sender': {
      ...base,
      kind: 'expiring_soon',
      expiresAt,
      to: ana,
      audience: 'sender',
    },
    'expiring_soon.signer': {
      ...base,
      kind: 'expiring_soon',
      expiresAt,
      to: luis,
      audience: 'signer',
    },
    'expired.sender': { ...base, kind: 'expired', expiresAt, to: ana, audience: 'sender' },
    'expired.signer': { ...base, kind: 'expired', expiresAt, to: luis, audience: 'signer' },
  };
}

/**
 * FR-07-016: every envelope email with sample data. Signer emails carry an
 * organization's colour (FR-07-011), so the two layouts can be told apart.
 */
export function envelopeEmailSamples(origin: string, logo: EmailImage | null): EmailSample[] {
  const render = (id: string, n: EnvelopeNotification, attached: boolean): EmailSample => {
    const email = envelopeEmail(n, {
      organizationName: 'Notaría Central',
      senderName: 'Ana Pérez',
      appOrigin: origin,
      recipientLink: `${origin}/firmar/ejemplo${n.kind === 'envelope_completed' ? '/copia' : ''}`,
      attached,
    });
    const colour = email.toSigner ? '#1F4E79' : EMAIL_COLOURS.brand;
    return { id, ...renderEmail(email.content, { colour, logo }) };
  };
  const all = notifications(origin);
  return [
    ...Object.entries(all).map(([id, n]) => render(id, n, true)),
    // FR-07-030: over 10 MB the email links to the copy instead of attaching it.
    render('envelope_completed.recipient.link', all['envelope_completed.recipient'], false),
  ];
}
