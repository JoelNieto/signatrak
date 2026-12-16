import type { MessageKey } from '@signatrak/shared/i18n';

/** FR-08-069..072: the written guides, in side-navigation order (FR-08-073). */
export interface Guide {
  /** The URL segment, `/docs/{slug}`; the Markdown file is `src/guides/{slug}.md`. */
  slug: string;
  title: MessageKey;
}

export const GUIDES: readonly Guide[] = [
  { slug: 'primeros-pasos', title: 'docs.guide.primerosPasos' },
  { slug: 'webhooks', title: 'docs.guide.webhooks' },
  { slug: 'modo-de-prueba', title: 'docs.guide.modoDePrueba' },
  { slug: 'cambios', title: 'docs.guide.cambios' },
];

export const guideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug) ?? null;

/** Where the web app's assets put the Markdown files and Scalar's bundle. */
export const DOCS_CONTENT = '/docs-content';
