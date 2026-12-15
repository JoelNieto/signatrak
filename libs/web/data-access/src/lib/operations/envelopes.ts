import { inject, Injectable } from '@angular/core';
import { queryOptions } from '@tanstack/angular-query';
import { graphql } from '../gql';
import type { EnvelopeFilterInput } from '../gql/graphql';
import { GraphqlClient } from '../graphql-client';
import { queryKeys } from '../query-keys';

export const ENVELOPE_LIST_PAGE_SIZE = 10;

const EnvelopeListQuery = graphql(`
  query EnvelopeList($filter: EnvelopeFilterInput, $page: Int!, $pageSize: Int!) {
    envelopes(filter: $filter, page: $page, pageSize: $pageSize) {
      total
      page
      pageSize
      items {
        id
        title
        status
        senderId
        lastActivityAt
        canSign
        allowedActions
        recipients {
          id
          name
          email
          type
          status
        }
      }
    }
  }
`);

const EnvelopeCountsQuery = graphql(`
  query EnvelopeCounts {
    envelopeCounts {
      all
      needsMySignature
      waitingForOthers
      completed
      drafts
      expiredOrDeclined
    }
  }
`);

/**
 * Query options for the envelope list. Inject once in a component and
 * call the methods inside `injectQuery(() => ...)`: the options function is
 * re-run reactively, outside an injection context.
 */
@Injectable({ providedIn: 'root' })
export class EnvelopeQueries {
  private readonly client = inject(GraphqlClient);

  list(filter: EnvelopeFilterInput, page: number) {
    return queryOptions({
      queryKey: queryKeys.envelopes.list(filter, page),
      queryFn: () =>
        this.client.request(EnvelopeListQuery, { filter, page, pageSize: ENVELOPE_LIST_PAGE_SIZE }),
    });
  }

  /** The sidebar's view counts; under the list key, so list invalidation refreshes them. */
  counts() {
    return queryOptions({
      queryKey: queryKeys.envelopes.counts(),
      queryFn: async () => (await this.client.request(EnvelopeCountsQuery)).envelopeCounts,
      staleTime: 30_000,
    });
  }
}
