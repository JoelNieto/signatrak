import type { DataAccessConfig } from '@signatrak/web/data-access';

/**
 * Local development. The dev actor matches the seed data
 * (`pnpm nx run server-db:db-seed`) and is only accepted by a non-production API.
 */
export const environment: DataAccessConfig = {
  graphqlUrl: `${location.origin}/graphql`,
  restUrl: `${location.origin}/v1`,
  graphqlWsUrl: `ws://${location.host}/graphql`,
  devActor: {
    userId: '00000000-0000-4000-8000-000000000101',
    organizationId: '00000000-0000-4000-8000-000000000001',
    role: 'owner',
  },
};
