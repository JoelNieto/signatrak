import { inject, Injectable } from '@angular/core';
import { mutationOptions, QueryClient, queryOptions } from '@tanstack/angular-query';
import { graphql } from '../gql';
import type { EnvelopeFilterInput } from '../gql/graphql';
import { GraphqlClient } from '../graphql-client';
import { queryKeys } from '../query-keys';

export const ENVELOPE_LIST_PAGE_SIZE = 25;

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

const EnvelopeDetailQuery = graphql(`
  query EnvelopeDetail($id: ID!) {
    envelope(id: $id) {
      id
      title
      subject
      message
      status
      routingEnabled
      expiresAt
      sentAt
      completedAt
      voidedAt
      voidReason
      lastActivityAt
      documents {
        id
        name
        order
        pageCount
      }
      recipients {
        id
        name
        email
        type
        status
        routingOrder
        sentAt
        viewedAt
        signedAt
        declinedAt
      }
    }
  }
`);

const CreateEnvelopeMutation = graphql(`
  mutation CreateEnvelope($input: CreateEnvelopeInput!) {
    createEnvelope(input: $input) {
      id
      title
      status
    }
  }
`);

/**
 * Query and mutation options for envelopes. Inject once in a component and
 * call the methods inside `injectQuery(() => ...)`: the options function is
 * re-run reactively, outside an injection context.
 */
@Injectable({ providedIn: 'root' })
export class EnvelopeQueries {
  private readonly client = inject(GraphqlClient);
  private readonly queryClient = inject(QueryClient);

  list(filter: EnvelopeFilterInput, page: number) {
    return queryOptions({
      queryKey: queryKeys.envelopes.list(filter, page),
      queryFn: () =>
        this.client.request(EnvelopeListQuery, { filter, page, pageSize: ENVELOPE_LIST_PAGE_SIZE }),
    });
  }

  detail(id: string) {
    return queryOptions({
      queryKey: queryKeys.envelopes.detail(id),
      queryFn: () => this.client.request(EnvelopeDetailQuery, { id }),
    });
  }

  create() {
    return mutationOptions({
      mutationFn: (title: string) =>
        this.client.request(CreateEnvelopeMutation, { input: { title } }),
      onSuccess: () =>
        this.queryClient.invalidateQueries({ queryKey: queryKeys.envelopes.lists() }),
    });
  }
}
