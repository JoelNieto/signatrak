import type { DataAccessConfig } from '@signatrak/web/data-access';

export const environment: DataAccessConfig = {
  graphqlUrl: `${location.origin}/graphql`,
  graphqlWsUrl: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/graphql`,
};
