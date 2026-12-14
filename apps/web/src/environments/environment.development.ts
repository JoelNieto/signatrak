import type { DataAccessConfig } from '@signatrak/web/data-access';

/**
 * Local development. Sign in at /iniciar-sesion with a seeded user
 * (`pnpm nx run server-db:db-seed`, see libs/server/db/src/seed.ts).
 */
export const environment: DataAccessConfig = {
  graphqlUrl: `${location.origin}/graphql`,
  restUrl: `${location.origin}/v1`,
  graphqlWsUrl: `ws://${location.host}/graphql`,
};
