import { inject, Injectable } from '@angular/core';
import { ClientError, GraphQLClient, type RequestOptions, type Variables } from 'graphql-request';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { DATA_ACCESS_CONFIG } from './config';
import { SessionState } from './session-state';

/**
 * Thin fetch client for typed documents (no Apollo, no normalized cache:
 * TanStack Query owns caching and invalidation by key).
 */
@Injectable({ providedIn: 'root' })
export class GraphqlClient {
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly session = inject(SessionState);
  /** The session cookie goes along (FR-01-012). */
  private readonly client = new GraphQLClient(this.config.graphqlUrl, { credentials: 'include' });

  async request<TResult, TVariables extends Variables>(
    document: TypedDocumentNode<TResult, TVariables>,
    variables?: TVariables,
  ): Promise<TResult> {
    try {
      return await this.client.request({ document, variables } as RequestOptions<
        Variables,
        TResult
      >);
    } catch (error) {
      if (error instanceof ClientError && isUnauthenticated(error)) this.session.expired();
      throw error;
    }
  }
}

function isUnauthenticated(error: ClientError): boolean {
  return (error.response.errors ?? []).some(
    (e) => (e.extensions as { code?: string } | undefined)?.code === 'UNAUTHENTICATED',
  );
}
