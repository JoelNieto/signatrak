import type { Actor } from '@signatrak/server/core';
import {
  createEnvelopeLoaders,
  type EnvelopeLoaders,
  type EnvelopesService,
} from '@signatrak/server/envelopes';

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  actor?: Actor;
}

export interface GqlContext {
  req: RequestLike;
  /** Per-request DataLoaders, created on first use for the resolved actor. */
  loaders(service: EnvelopesService, actor: Actor): EnvelopeLoaders;
}

interface ContextInput {
  req?: RequestLike;
  /** graphql-ws: connection params sent by the client on connect. */
  connectionParams?: Record<string, unknown>;
  extra?: { connectionParams?: Record<string, unknown> };
}

export function createGqlContext(input: ContextInput): GqlContext {
  // Over WebSocket there is no HTTP request; headers arrive as connection params.
  const params = input.connectionParams ?? input.extra?.connectionParams ?? {};
  const req: RequestLike = input.req ?? {
    headers: Object.fromEntries(
      Object.entries(params).map(([k, v]) => [k.toLowerCase(), String(v)]),
    ),
  };
  let cached: EnvelopeLoaders | undefined;
  return {
    req,
    loaders(service, actor) {
      cached ??= createEnvelopeLoaders(service, actor);
      return cached;
    },
  };
}
