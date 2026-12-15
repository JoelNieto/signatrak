import type { EnvelopeFilterInput, TemplateFilterInput } from './gql/graphql';

/**
 * Single source of TanStack Query keys (tech-stack guardrail). Invalidate by
 * these prefixes: `queryKeys.envelopes.all` covers every list and detail.
 */
export const queryKeys = {
  envelopes: {
    all: ['envelopes'] as const,
    lists: () => [...queryKeys.envelopes.all, 'list'] as const,
    list: (filter: EnvelopeFilterInput, page: number) =>
      [...queryKeys.envelopes.lists(), filter, page] as const,
    counts: () => [...queryKeys.envelopes.lists(), 'counts'] as const,
    details: () => [...queryKeys.envelopes.all, 'detail'] as const,
    detail: (id: string) => [...queryKeys.envelopes.details(), id] as const,
  },
  documents: {
    page: (documentId: string, page: number) => ['documents', documentId, 'page', page] as const,
  },
  recipientSuggestions: (query: string) =>
    ['recipientSuggestions', query.trim().toLowerCase()] as const,
  organization: ['organization'] as const,
  templates: {
    all: ['templates'] as const,
    lists: () => [...queryKeys.templates.all, 'list'] as const,
    list: (filter: TemplateFilterInput) => [...queryKeys.templates.lists(), filter] as const,
    detail: (id: string) => [...queryKeys.templates.all, 'detail', id] as const,
    page: (documentId: string, page: number) =>
      [...queryKeys.templates.all, 'page', documentId, page] as const,
  },
};
