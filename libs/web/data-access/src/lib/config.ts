import { InjectionToken } from '@angular/core';

export interface DataAccessConfig {
  graphqlUrl: string;
  graphqlWsUrl: string;
  /** Absolute base of the REST API, e.g. https://app.signatrak.com/v1 (file transfer). */
  restUrl: string;
}

export const DATA_ACCESS_CONFIG = new InjectionToken<DataAccessConfig>('DATA_ACCESS_CONFIG');
