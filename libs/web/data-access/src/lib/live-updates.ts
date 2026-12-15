import { DestroyRef, inject, Injectable } from '@angular/core';
import { QueryClient } from '@tanstack/angular-query';
import { createClient, type Client } from 'graphql-ws';
import { DATA_ACCESS_CONFIG } from './config';
import { queryKeys } from './query-keys';

/**
 * Live envelope status over graphql-ws (FR-03-051). Events only invalidate
 * TanStack Query keys; the queries refetch through the normal path.
 */
@Injectable({ providedIn: 'root' })
export class EnvelopeLiveUpdates {
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly queryClient = inject(QueryClient);
  private client?: Client;

  private ws(): Client {
    this.client ??= createClient({
      url: this.config.graphqlWsUrl,
      lazy: true,
    });
    return this.client;
  }

  /** Watches one envelope until the caller's DestroyRef fires. */
  watch(id: string, destroyRef: DestroyRef = inject(DestroyRef)): void {
    const dispose = this.ws().subscribe(
      {
        query:
          'subscription EnvelopeUpdated($id: ID!) { envelopeUpdated(id: $id) { id status lastActivityAt } }',
        variables: { id },
      },
      {
        next: () => {
          void this.queryClient.invalidateQueries({ queryKey: queryKeys.envelopes.detail(id) });
          void this.queryClient.invalidateQueries({ queryKey: queryKeys.envelopes.lists() });
        },
        error: () => undefined,
        complete: () => undefined,
      },
    );
    destroyRef.onDestroy(dispose);
  }

  /** FR-03-060: any envelope of the organization changed; lists and view counts refetch. */
  watchLists(destroyRef: DestroyRef = inject(DestroyRef)): void {
    const dispose = this.ws().subscribe(
      { query: 'subscription EnvelopeListUpdated { envelopeListUpdated { envelopeId } }' },
      {
        next: () => {
          void this.queryClient.invalidateQueries({ queryKey: queryKeys.envelopes.lists() });
        },
        error: () => undefined,
        complete: () => undefined,
      },
    );
    destroyRef.onDestroy(dispose);
  }

  /** FR-07-050: the bell's unread count, pushed when it changes. */
  watchUnreadNotifications(
    onCount: (count: number) => void,
    destroyRef: DestroyRef = inject(DestroyRef),
  ): void {
    const dispose = this.ws().subscribe<{ unreadNotificationCountChanged: number }>(
      { query: 'subscription UnreadNotificationCount { unreadNotificationCountChanged }' },
      {
        next: ({ data }) => {
          if (data) onCount(data.unreadNotificationCountChanged);
        },
        error: () => undefined,
        complete: () => undefined,
      },
    );
    destroyRef.onDestroy(dispose);
  }
}
