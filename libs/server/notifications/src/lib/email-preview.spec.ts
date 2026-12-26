import { describe, expect, it } from 'vitest';
import { emailPreviewPage } from './email-preview';
import { envelopeEmailSamples } from './envelope-email-samples';

const logo = { contentId: 'signatrak-logo', alt: 'SignaTrak', width: 160, height: 32 };
const samples = envelopeEmailSamples('https://app.signatrak.test', logo);

describe('email preview (FR-07-016)', () => {
  it.each(samples)('$id has a subject, HTML and text with every parameter filled in', (s) => {
    for (const part of [s.subject, s.html, s.text]) {
      expect(part).not.toBe('');
      expect(part).not.toMatch(/\{\w+\}|undefined/);
    }
  });

  it('lists each sample once, with its text escaped and its HTML in a sandboxed frame', () => {
    const page = emailPreviewPage([{ title: 'Sobres', samples }]);
    expect(new Set(samples.map((s) => s.id)).size).toBe(samples.length);
    expect(page.match(/<iframe sandbox=""/g)).toHaveLength(samples.length);
    for (const s of samples) expect(page).toContain(`<section id="${s.id}">`);
    expect(page).toContain('&lt;Gracias&gt;');
    expect(page).not.toContain('<Gracias>');
  });

  it('replaces inline attachments with the image itself', () => {
    const png = new Uint8Array([1, 2, 3]);
    const page = emailPreviewPage([{ title: 'Sobres', samples }], new Map([[logo.contentId, png]]));
    expect(page).toContain('data:image/png;base64,AQID');
    expect(page).not.toContain('cid:');
  });
});
