import { describe, expect, it } from 'vitest';
import { EMAIL_COLOURS, escapeHtml, renderEmail, type EmailContent } from './email-layout';

const button = {
  label: 'Revisar y firmar',
  url: 'https://app.signatrak.app/firmar/abc',
  hint: 'Si el botón no funciona, copie este enlace en su navegador:',
};
const content: EmailContent = {
  subject: 'Por favor firme: Contrato',
  preheader: 'Ana le envió un documento para firmar.',
  greeting: 'Hola, Luis:',
  paragraphs: ['Ana, de Notaría Central, le envió “Contrato” para firmar.'],
  quote: { label: 'Mensaje de Ana:', text: '<a href="x">clic</a>\nGracias' },
  button,
  footer: ['Enviado por Ana (Notaría Central) a través de SignaTrak.'],
};

describe('renderEmail', () => {
  it('FR-07-010: an HTML and a text part with the same words', () => {
    const email = renderEmail(content, { colour: '#1f4e79', logo: null });
    for (const words of ['Hola, Luis:', 'Revisar y firmar', 'Enviado por Ana']) {
      expect(email.html).toContain(escapeHtml(words));
      expect(email.text).toContain(words);
    }
    expect(email.subject).toBe(content.subject);
  });

  it('FR-07-014, AC-07-05: what the sender typed is shown as typed, never as markup', () => {
    const email = renderEmail(content, { colour: '#1f4e79', logo: null });
    expect(email.html).not.toContain('<a href="x">');
    expect(email.html).toContain('&lt;a href=&quot;x&quot;&gt;clic&lt;/a&gt;<br>Gracias');
    expect(email.text).toContain('<a href="x">clic</a>\nGracias');
  });

  it('FR-07-013: one button, with the same link printed below it', () => {
    const { html, text } = renderEmail(content, { colour: '#1f4e79', logo: null });
    expect(html.match(/href="https:\/\/app\.signatrak\.app\/firmar\/abc"/g)).toHaveLength(2);
    expect(text).toContain('Revisar y firmar: https://app.signatrak.app/firmar/abc');
  });

  it('FR-07-014: refuses a link that is not http(s)', () => {
    expect(() =>
      renderEmail(
        { ...content, button: { ...button, url: 'javascript:alert(1)' } },
        { colour: '#1f4e79', logo: null },
      ),
    ).toThrow(/non-http/);
  });

  it('FR-07-011, AC-07-04: the brand colour paints the header bar and the logo is an inline image', () => {
    const { html } = renderEmail(content, {
      colour: '#1F4E79',
      logo: { contentId: 'organization-logo', alt: 'Notaría Central', width: 160, height: 80 },
    });
    expect(html).toContain('height:6px;background:#1F4E79');
    expect(html).toContain('src="cid:organization-logo"');
    expect(html).toContain('alt="Notaría Central" width="160" height="80"');
    // The button stays SignaTrak indigo: the brand colour is only the header bar (FR-02-031).
    expect(html).toContain(`background:${EMAIL_COLOURS.brand};border-radius:6px`);
  });

  it('shows a one-time code large', () => {
    const { html, text } = renderEmail(
      { ...content, code: '482913', quote: undefined, button: undefined },
      { colour: EMAIL_COLOURS.brand, logo: null },
    );
    expect(html).toContain('font-size:32px');
    expect(html).toContain('482913');
    expect(text).toContain('482913');
  });

  it('turns links in account emails into links', () => {
    const { html } = renderEmail(
      {
        ...content,
        paragraphs: ['Abre este enlace: https://app.signatrak.app/restablecer?t=1&u=2'],
        linkify: true,
        quote: undefined,
        button: undefined,
      },
      { colour: EMAIL_COLOURS.brand, logo: null },
    );
    expect(html).toContain(
      '<a href="https://app.signatrak.app/restablecer?t=1&amp;u=2" style="color:#3730a3;">',
    );
  });
});
