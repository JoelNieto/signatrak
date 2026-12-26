import { escapeHtml, type RenderedEmail } from './email-layout';

/** One email on the preview page: its kind, and the audience when a kind has two versions. */
export interface EmailSample extends RenderedEmail {
  id: string;
}

export interface EmailSampleGroup {
  title: string;
  samples: readonly EmailSample[];
}

const STYLE = `
body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#15132e;display:grid;grid-template-columns:260px 1fr}
nav{position:sticky;top:0;height:100vh;overflow:auto;box-sizing:border-box;padding:16px;border-right:1px solid #e2e0ec}
nav a{display:block;color:#3730a3;overflow-wrap:anywhere}
main{padding:16px 24px;min-width:0}
section{margin:0 0 48px}
h2{font-size:14px;margin:16px 0 4px}h3{font:600 14px ui-monospace,monospace;margin:0}
.parts{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:16px;margin-top:8px}
iframe{width:100%;height:640px;border:1px solid #e2e0ec;resize:vertical}
pre{margin:0;padding:16px;background:#f6f5fb;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
`;

/**
 * FR-07-016: one page with every email, in HTML and text. `images` are the
 * inline attachments by content id, since a browser cannot resolve `cid:`.
 * Each email sits in a sandboxed frame, so its styles and links stay inside.
 */
export function emailPreviewPage(
  groups: readonly EmailSampleGroup[],
  images: ReadonlyMap<string, Uint8Array> = new Map(),
): string {
  const withImages = (html: string) =>
    html.replace(/src="cid:([^"]+)"/g, (src, id: string) => {
      const png = images.get(id);
      return png ? `src="data:image/png;base64,${Buffer.from(png).toString('base64')}"` : src;
    });
  const nav = groups
    .map(
      (g) =>
        `<h2>${escapeHtml(g.title)}</h2>${g.samples
          .map((s) => `<a href="#${escapeHtml(s.id)}">${escapeHtml(s.id)}</a>`)
          .join('')}`,
    )
    .join('');
  const sections = groups
    .flatMap((g) => g.samples)
    .map(
      (s) => `<section id="${escapeHtml(s.id)}"><h3>${escapeHtml(s.id)}</h3>
<div>${escapeHtml(s.subject)}</div>
<div class="parts"><iframe sandbox="" loading="lazy" title="${escapeHtml(s.id)}" srcdoc="${escapeHtml(withImages(s.html))}"></iframe>
<pre>${escapeHtml(s.text)}</pre></div></section>`,
    )
    .join('\n');
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>/dev/correos</title><style>${STYLE}</style></head>
<body><nav>${nav}</nav><main>${sections}</main></body></html>`;
}
