import type { GraphQLFormattedError } from 'graphql';

const CODES: Record<number, string> = {
  400: 'BAD_USER_INPUT',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
};

/**
 * Maps Nest HTTP exceptions to stable GraphQL error codes and strips internals.
 * Not-found is used for other tenants' data too (XR-03), so it never says more.
 */
export function formatGraphqlError(
  formatted: GraphQLFormattedError,
  isProduction: boolean,
): GraphQLFormattedError {
  const original = formatted.extensions?.['originalError'] as { statusCode?: number } | undefined;
  const status = original?.statusCode ?? (formatted.extensions?.['status'] as number | undefined);
  const code = (status && CODES[status]) ?? (formatted.extensions?.['code'] as string | undefined);
  // Unexpected errors can carry SQL or internals: never show them in production.
  const internal = !code || code === 'INTERNAL_SERVER_ERROR';
  return {
    message: internal && isProduction ? 'Internal server error' : formatted.message,
    locations: formatted.locations,
    path: formatted.path,
    extensions: {
      code: code ?? 'INTERNAL_SERVER_ERROR',
      ...(isProduction ? {} : { stacktrace: formatted.extensions?.['stacktrace'] }),
    },
  };
}
