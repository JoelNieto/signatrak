import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { provideTanStackQuery, QueryClient } from '@tanstack/angular-query';
import { DATA_ACCESS_CONFIG, type DataAccessConfig } from './config';
import { AccountSecurity } from './account-security';
import { GraphqlClient } from './graphql-client';
import { EnvelopeLiveUpdates } from './live-updates';
import { MemberSigning } from './member-signing';
import { AccountProfile } from './operations/account';
import { DevelopersAdmin } from './operations/developers';
import { EnvelopeCommands, EnvelopeWorkspaceQueries } from './operations/envelope-editor';
import { EnvelopeQueries } from './operations/envelopes';
import { NotificationInbox } from './operations/notifications';
import { OrganizationAdmin } from './operations/organization';
import { TemplateCommands, TemplateQueries } from './operations/templates';
import { RecentEnvelopes } from './recent-envelopes';
import { MemberSession } from './session';
import { SessionState } from './session-state';
import { DocumentUploads } from './uploads';

/**
 * Every service of this library. The sender routes register the data layer, not
 * the app root (FR-04-052), and a root service cannot see a route's providers:
 * listed here, each one is created next to the config and query client it needs.
 */
const SERVICES = [
  AccountProfile,
  AccountSecurity,
  DevelopersAdmin,
  DocumentUploads,
  EnvelopeCommands,
  EnvelopeLiveUpdates,
  EnvelopeQueries,
  EnvelopeWorkspaceQueries,
  GraphqlClient,
  MemberSession,
  MemberSigning,
  NotificationInbox,
  OrganizationAdmin,
  RecentEnvelopes,
  SessionState,
  TemplateCommands,
  TemplateQueries,
];

/** Registers TanStack Query, the GraphQL endpoints and the services for the sender app. */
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
    ...SERVICES,
  ]);
}
