/**
 * FR-07-010..015: one layout for every email, rendered as table-based HTML
 * with inline styles (what mail clients understand) plus a text part with the
 * same words. Everything a sender or signer typed is escaped (FR-07-014).
 */

/** Design-system tokens (libs/web/ui/src/styles/tokens.css, light theme) as hex: mail has no CSS variables. */
export const EMAIL_COLOURS = {
  surface: '#ffffff',
  surfaceRaised: '#f6f5fb',
  line: '#e2e0ec',
  ink: '#15132e',
  inkMuted: '#56536f',
  brand: '#3730a3',
  onBrand: '#ffffff',
} as const;

export interface EmailImage {
  /** Referenced as `cid:` and sent as an inline attachment. */
  contentId: string;
  alt: string;
  width: number;
  height: number;
}

/** FR-07-011: the organization's logo and colour for signer emails; SignaTrak's otherwise. */
export interface EmailBrand {
  /** Header bar colour. */
  colour: string;
  logo: EmailImage | null;
}

export interface EmailContent {
  subject: string;
  /** Preview line shown by mail clients after the subject (BR-07-10: no field values or reasons). */
  preheader: string;
  greeting?: string;
  paragraphs: readonly string[];
  /** A one-time code, shown large right after the paragraphs (FR-04-010). */
  code?: string;
  /** Paragraphs after the code. */
  afterCode?: readonly string[];
  /** Text someone typed (sender's message, decline or void reason), escaped with line breaks kept. */
  quote?: { label: string; text: string };
  /** FR-07-013: one primary button, with the same link printed below it. */
  button?: { label: string; url: string; hint: string };
  footer: readonly string[];
  /** Account emails carry their links inside the paragraphs; turn those into links in HTML. */
  linkify?: boolean;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escaped text with its line breaks kept. */
function textToHtml(value: string, linkify = false): string {
  let html = escapeHtml(value);
  if (linkify) {
    html = html.replace(
      /https?:\/\/[^\s<]+/g,
      (url) => `<a href="${url}" style="color:${EMAIL_COLOURS.brand};">${url}</a>`,
    );
  }
  return html.replace(/\r?\n/g, '<br>');
}

/** Only http(s) links reach an href (FR-07-014). */
function safeUrl(url: string): string {
  if (!/^https?:\/\//i.test(url)) throw new Error(`Refusing to render a non-http link: ${url}`);
  return escapeHtml(url);
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function renderEmail(content: EmailContent, brand: EmailBrand): RenderedEmail {
  const p = (inner: string, extra = '') =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${EMAIL_COLOURS.ink};${extra}">${inner}</p>`;

  const blocks: string[] = [];
  if (content.greeting) blocks.push(p(escapeHtml(content.greeting)));
  for (const paragraph of content.paragraphs)
    blocks.push(p(textToHtml(paragraph, content.linkify)));
  if (content.code) {
    blocks.push(
      `<p style="margin:8px 0 24px;font-size:32px;line-height:40px;font-weight:700;letter-spacing:8px;color:${EMAIL_COLOURS.ink};font-family:Menlo,Consolas,monospace;">${escapeHtml(content.code)}</p>`,
    );
  }
  for (const paragraph of content.afterCode ?? []) blocks.push(p(textToHtml(paragraph)));
  if (content.quote) {
    blocks.push(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td style="background:${EMAIL_COLOURS.surfaceRaised};border-left:3px solid ${EMAIL_COLOURS.line};padding:12px 16px;font-size:15px;line-height:22px;color:${EMAIL_COLOURS.ink};"><strong>${escapeHtml(content.quote.label)}</strong><br>${textToHtml(content.quote.text)}</td></tr></table>`,
    );
  }
  if (content.button) {
    const url = safeUrl(content.button.url);
    blocks.push(
      `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="background:${EMAIL_COLOURS.brand};border-radius:6px;"><a href="${url}" style="display:inline-block;padding:12px 24px;font-size:16px;font-weight:600;color:${EMAIL_COLOURS.onBrand};text-decoration:none;">${escapeHtml(content.button.label)}</a></td></tr></table>`,
      `<p style="margin:0 0 16px;font-size:13px;line-height:20px;color:${EMAIL_COLOURS.inkMuted};">${escapeHtml(content.button.hint)}<br><a href="${url}" style="color:${EMAIL_COLOURS.brand};word-break:break-all;">${url}</a></p>`,
    );
  }

  const logo = brand.logo
    ? `<img src="cid:${escapeHtml(brand.logo.contentId)}" alt="${escapeHtml(brand.logo.alt)}" width="${brand.logo.width}" height="${brand.logo.height}" style="display:block;border:0;max-width:100%;height:auto;">`
    : '';
  const footer = content.footer
    .map(
      (line) =>
        `<p style="margin:0 0 8px;font-size:13px;line-height:20px;color:${EMAIL_COLOURS.inkMuted};">${textToHtml(line)}</p>`,
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.subject)}</title></head>
<body style="margin:0;padding:0;background:${EMAIL_COLOURS.surfaceRaised};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${EMAIL_COLOURS.surfaceRaised};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${EMAIL_COLOURS.surface};border:1px solid ${EMAIL_COLOURS.line};border-radius:8px;">
<tr><td style="height:6px;background:${escapeHtml(brand.colour)};border-radius:8px 8px 0 0;font-size:0;line-height:0;">&nbsp;</td></tr>
${logo ? `<tr><td style="padding:24px 32px 0;">${logo}</td></tr>` : ''}
<tr><td style="padding:24px 32px 8px;">${blocks.join('\n')}</td></tr>
<tr><td style="padding:16px 32px 24px;border-top:1px solid ${EMAIL_COLOURS.line};">${footer}</td></tr>
</table></td></tr></table>
</body></html>`;

  const text = [
    ...(content.greeting ? [content.greeting] : []),
    ...content.paragraphs,
    ...(content.code ? [content.code] : []),
    ...(content.afterCode ?? []),
    ...(content.quote ? [`${content.quote.label}\n${content.quote.text}`] : []),
    ...(content.button ? [`${content.button.label}: ${content.button.url}`] : []),
    '--',
    ...content.footer,
  ].join('\n\n');

  return { subject: content.subject, html, text };
}
