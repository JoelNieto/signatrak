import { inject, Injectable } from '@angular/core';
import { GraphQLClient, type RequestOptions, type Variables } from 'graphql-request';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { DATA_ACCESS_CONFIG, devActorHeaders } from './config';

/**
 * Thin fetch client for typed documents (no Apollo, no normalized cache:
 * TanStack Query owns caching and invalidation by key).
 */
@Injectable({ providedIn: 'root' })
export class GraphqlClient {
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly client = new GraphQLClient(this.config.graphqlUrl, {
    credentials: 'include',
    headers: devActorHeaders(this.config.devActor),
  });

  request<TResult, TVariables extends Variables>(
    document: TypedDocumentNode<TResult, TVariables>,
    variables?: TVariables,
  ): Promise<TResult> {
    return this.client.request({ document, variables } as RequestOptions<Variables, TResult>);
  }
}
