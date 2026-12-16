import { Marked, type Tokens } from 'marked';

/** A heading's anchor: lower case, accents removed, words joined by hyphens. */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export interface RenderedGuide {
  html: string;
  /** Level-2 headings, for the "on this page" list. */
  sections: { id: string; text: string }[];
}

/**
 * Guides are our own Markdown, reviewed in PRs (FR-08-069..072). Headings get
 * anchors; links to other guides stay inside the app.
 */
export function renderGuide(markdown: string): RenderedGuide {
  const sections: RenderedGuide['sections'] = [];
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth, text }: Tokens.Heading): string {
        const id = slugify(text);
        if (depth === 2) sections.push({ id, text });
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
    },
  });
  const html = marked.parse(markdown, { async: false });
  return { html, sections };
}
