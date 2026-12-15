import type { EnvelopeCountsQuery, EnvelopeQuickFilter } from './gql/graphql';

/**
 * The envelope views in the sidebar and the list's `?vista=` parameter. Each
 * view is a quick filter (FR-03-061); "todos" is the unfiltered list.
 */
export const ENVELOPE_VIEWS = [
  { slug: 'requieren-mi-firma', quick: 'needsMySignature' },
  { slug: 'esperando-a-otros', quick: 'waitingForOthers' },
  { slug: 'borradores', quick: 'drafts' },
  { slug: 'completados', quick: 'completed' },
  { slug: 'vencidos-o-rechazados', quick: 'expiredOrDeclined' },
] as const satisfies readonly { slug: string; quick: EnvelopeQuickFilter }[];

export type EnvelopeViewSlug = (typeof ENVELOPE_VIEWS)[number]['slug'];
export type EnvelopeCounts = EnvelopeCountsQuery['envelopeCounts'];

/** The quick filter for a `?vista=` value; unknown values mean the whole list. */
export function quickFilterForView(slug: string | null | undefined): EnvelopeQuickFilter | null {
  return ENVELOPE_VIEWS.find((v) => v.slug === slug)?.quick ?? null;
}

/** The `?vista=` value for a quick filter, or null for the whole list. */
export function viewForQuickFilter(quick: EnvelopeQuickFilter | null): EnvelopeViewSlug | null {
  return ENVELOPE_VIEWS.find((v) => v.quick === quick)?.slug ?? null;
}
