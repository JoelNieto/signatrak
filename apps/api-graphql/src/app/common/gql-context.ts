import type { Actor } from '@signatrak/server/core';
import {
  createEnvelopeLoaders,
  type EnvelopeLoaders,
  type EnvelopesService,
} from '@signatrak/server/envelopes';

type Headers = Record<string, string | string[] | undefined>;

interface RequestLike {
  headers: Headers;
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
  /** graphql-ws: `request` is the HTTP upgrade request, which carries the session cookie. */
  extra?: { connectionParams?: Record<string, unknown>; request?: { headers: Headers } };
}

export function createGqlContext(input: ContextInput): GqlContext {
  const req: RequestLike = input.req ?? { headers: socketHeaders(input) };
  let cached: EnvelopeLoaders | undefined;
  return {
    req,
    loaders(service, actor) {
      cached ??= createEnvelopeLoaders(service, actor);
      return cached;
    },
  };
}

/**
 * Over WebSocket there is no HTTP request per operation. The session cookie
 * comes from the upgrade request (FR-01-012); connection params can add
 * headers but never replace the cookie.
 */
function socketHeaders(input: ContextInput): Headers {
  const params = input.connectionParams ?? input.extra?.connectionParams ?? {};
  const fromParams = Object.fromEntries(
    Object.entries(params).map(([k, v]) => [k.toLowerCase(), String(v)]),
  );
  const upgrade = input.extra?.request?.headers ?? {};
  const headers: Headers = { ...fromParams };
  for (const name of ['cookie', 'origin', 'user-agent', 'x-forwarded-for']) {
    if (upgrade[name] !== undefined) headers[name] = upgrade[name];
    else delete headers[name];
  }
  return headers;
}
