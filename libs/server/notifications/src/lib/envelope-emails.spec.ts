import { describe, expect, it } from 'vitest';
import type { EnvelopeNotification } from '@signatrak/server/core';
import { envelopeEmail, signerFromHeader, type EnvelopeEmailContext } from './envelope-emails';
import { addressOf } from './queued-notifier';

const ctx: EnvelopeEmailContext = {
  organizationName: 'Notaría Central',
  senderName: 'Ana Pérez',
  appOrigin: 'https://app.signatrak.app',
  recipientLink: 'https://app.signatrak.app/firmar/xyz',
};
const base = { envelopeId: 'env-1', envelopeTitle: 'Contrato de arriendo' };
const luis = { name: 'Luis Gómez', email: 'luis@cliente.pa' };
const ana = { name: 'Ana Pérez', email: 'ana@notaria.pa' };

const request: EnvelopeNotification = {
  ...base,
  kind: 'signing_request',
  subject: 'Por favor firme: Contrato de arriendo',
  message: 'Gracias, Luis.',
  senderName: 'Ana Pérez',
  to: { ...luis, recipientId: 'r-1', phone: null },
  signingUrl: 'https://app.signatrak.app/firmar/abc',
  expiresAt: new Date('2026-12-16T04:59:00Z'),
};

/** Every kind and audience in the catalogue (FRD-07 "Email catalogue and messages"). */
const catalogue: [EnvelopeNotification, string, boolean][] = [
  [request, 'Por favor firme: Contrato de arriendo', true],
  [{ ...request, kind: 'reminder' }, 'Recordatorio: Por favor firme: Contrato de arriendo', true],
  [
    {
      ...base,
      kind: 'verification_code',
      channel: 'email',
      code: '482913',
      to: { ...luis, phone: null },
    },
    'Su código para firmar “Contrato de arriendo”',
    true,
  ],
  [
    { ...base, kind: 'recipient_signed', signerName: 'Luis Gómez', to: ana },
    'Luis Gómez firmó “Contrato de arriendo”',
    false,
  ],
  [
    {
      ...base,
      kind: 'recipient_declined',
      signerName: 'Luis Gómez',
      reason: 'Precio',
      to: ana,
      audience: 'sender',
    },
    'Luis Gómez rechazó “Contrato de arriendo”',
    false,
  ],
  [
    {
      ...base,
      kind: 'recipient_declined',
      signerName: 'Luis Gómez',
      reason: 'Precio',
      to: luis,
      audience: 'recipient',
    },
    'Se rechazó “Contrato de arriendo”',
    true,
  ],
  [
    { ...base, kind: 'envelope_completed', to: ana, audience: 'sender' },
    'Completado: “Contrato de arriendo”',
    false,
  ],
  [
    { ...base, kind: 'envelope_completed', to: luis, audience: 'recipient' },
    'Completado: “Contrato de arriendo”',
    true,
  ],
  [
    {
      ...base,
      kind: 'expiring_soon',
      expiresAt: new Date('2026-12-16T04:59:00Z'),
      to: luis,
      audience: 'signer',
    },
    'Vence pronto: “Contrato de arriendo”',
    true,
  ],
  [
    {
      ...base,
      kind: 'expiring_soon',
      expiresAt: new Date('2026-12-16T04:59:00Z'),
      to: ana,
      audience: 'sender',
    },
    'Tu sobre “Contrato de arriendo” vence el 15 de diciembre de 2026, 23:59',
    false,
  ],
  [
    { ...base, kind: 'expired', expiresAt: null, to: luis, audience: 'signer' },
    'Venció: “Contrato de arriendo”',
    true,
  ],
  [
    { ...base, kind: 'expired', expiresAt: null, to: ana, audience: 'sender' },
    'Venció: “Contrato de arriendo”',
    false,
  ],
  [
    { ...base, kind: 'voided', reason: 'Cambio de precio', to: luis },
    'Anulado: “Contrato de arriendo”',
    true,
  ],
  [
    { ...base, kind: 'recipient_corrected_old_address', to: luis },
    'Ya no necesita firmar “Contrato de arriendo”',
    true,
  ],
  [
    {
      ...base,
      kind: 'delivery_bounced',
      recipientEmail: 'luis@cliente.pa',
      to: ana,
      audience: 'sender',
    },
    'No pudimos entregar “Contrato de arriendo” a luis@cliente.pa',
    false,
  ],
];

describe('envelopeEmail (FR-07-010)', () => {
  it.each(catalogue)('%#: %o has the catalogue subject', (n, subject, toSigner) => {
    const email = envelopeEmail(n, ctx);
    expect(email.content.subject).toBe(subject);
    expect(email.toSigner).toBe(toSigner);
    expect(email.content.greeting).toBe(`Hola, ${n.to.name}:`);
  });

  it('XR-01: signers are addressed as usted and members as tú', () => {
    const signer = envelopeEmail(catalogue[10][0], ctx); // expired, signer
    expect(signer.content.paragraphs.join(' ')).toContain('comuníquese con Ana Pérez');
    expect(signer.content.footer.join(' ')).toContain('Si no esperaba este correo');
    const member = envelopeEmail(catalogue[11][0], ctx); // expired, sender
    expect(member.content.paragraphs.join(' ')).toContain('Si aún lo necesitas');
    expect(member.content.footer.join(' ')).toContain('Recibes este correo porque enviaste');
  });

  it('FR-07-013: the signing request carries the link, expiry and the sender message', () => {
    const { content } = envelopeEmail(request, ctx);
    expect(content.paragraphs).toEqual([
      'Ana Pérez, de Notaría Central, le envió “Contrato de arriendo” para firmar.',
      'Puede firmar hasta el 15 de diciembre de 2026, 23:59.',
    ]);
    expect(content.quote).toEqual({ label: 'Mensaje de Ana Pérez:', text: 'Gracias, Luis.' });
    expect(content.button?.url).toBe('https://app.signatrak.app/firmar/abc');
  });

  it('BR-07-10: subjects and preview text never carry the reason or the message', () => {
    for (const [n] of catalogue) {
      const { content } = envelopeEmail(n, ctx);
      for (const secret of ['Precio', 'Cambio de precio', 'Gracias, Luis.', '482913']) {
        expect(content.subject).not.toContain(secret);
        expect(content.preheader).not.toContain(secret);
      }
    }
  });

  it('FR-07-030, FR-07-031: the completed copy says whether the PDF is attached and links to the signer', () => {
    const n = catalogue[7][0];
    expect(envelopeEmail(n, { ...ctx, attached: true }).content.paragraphs[1]).toContain(
      'Adjuntamos',
    );
    const linked = envelopeEmail(n, { ...ctx, attached: false });
    expect(linked.content.paragraphs[1]).toContain('desde el enlace');
    expect(linked.content.button?.url).toBe('https://app.signatrak.app/firmar/xyz');
  });

  it('members get a button to the envelope in the app', () => {
    const { content } = envelopeEmail(catalogue[3][0], ctx);
    expect(content.button?.url).toBe('https://app.signatrak.app/sobres/env-1');
  });
});

describe('signerFromHeader (FR-07-017)', () => {
  it('shows the sender "vía SignaTrak" from the notifications address', () => {
    expect(signerFromHeader('Ana Pérez', 'notificaciones@signatrak.app')).toBe(
      '"Ana Pérez vía SignaTrak" <notificaciones@signatrak.app>',
    );
  });

  it('cannot be used to inject headers or addresses', () => {
    expect(signerFromHeader('Ana"\r\nBcc: x@y.z <evil@x.com>', 'n@s.app')).toBe(
      '"Ana Bcc: x@y.z evil@x.com vía SignaTrak" <n@s.app>',
    );
  });
});

describe('addressOf (FR-07-040)', () => {
  it('sends an SMS code to the phone and everything else by email', () => {
    expect(
      addressOf({
        ...base,
        kind: 'verification_code',
        channel: 'sms',
        code: '1',
        to: { ...luis, phone: '+50761234567' },
      }),
    ).toEqual({ channel: 'sms', toAddress: '+50761234567' });
    expect(addressOf(request)).toEqual({ channel: 'email', toAddress: 'luis@cliente.pa' });
  });
});
