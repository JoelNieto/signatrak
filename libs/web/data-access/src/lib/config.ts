import { InjectionToken, makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { provideTanStackQuery, QueryClient } from '@tanstack/angular-query';

export interface DevActor {
  userId: string;
  organizationId: string;
  role: 'owner' | 'admin' | 'member';
}

export interface DataAccessConfig {
  graphqlUrl: string;
  graphqlWsUrl: string;
  /** Absolute base of the REST API, e.g. https://app.signatrak.com/v1 (file transfer). */
  restUrl: string;
  /**
   * Development only, until FRD-01 auth exists: sent as x-dev-* headers.
   * The API rejects these headers in production.
   */
  devActor?: DevActor;
}

export const DATA_ACCESS_CONFIG = new InjectionToken<DataAccessConfig>('DATA_ACCESS_CONFIG');

/** Registers TanStack Query and the GraphQL endpoints for the sender app. */
export function provideDataAccess(config: DataAccessConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: DATA_ACCESS_CONFIG, useValue: config },
    provideTanStackQuery(
      () =>
        new QueryClient({
          defaultOptions: {
            queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
          },
        }),
    ),
  ]);
}

export function devActorHeaders(actor?: DevActor): Record<string, string> {
  if (!actor) return {};
  return {
    'x-dev-user-id': actor.userId,
    'x-dev-org-id': actor.organizationId,
    'x-dev-role': actor.role,
  };
}
