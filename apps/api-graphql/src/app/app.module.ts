import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ScheduleModule } from '@nestjs/schedule';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import depthLimit from 'graphql-depth-limit';
import { AuthModule } from '@signatrak/server/auth';
import {
  CoreModule,
  isCrossSiteWrite,
  SERVER_ENV,
  type RequestHeaders,
  type ServerEnv,
} from '@signatrak/server/core';
import { EnvelopesModule } from '@signatrak/server/envelopes';
import { HealthController } from './common/health.controller';
import { ComplexityPlugin } from './common/complexity.plugin';
import { createGqlContext } from './common/gql-context';
import { formatGraphqlError } from './common/format-error';
import { EnvelopesResolver } from './envelopes/envelopes.resolver';
import { RecipientResolver } from './envelopes/recipient.resolver';
import { EnvelopeMutationsResolver } from './envelopes/envelope-mutations.resolver';
import { AuditModule } from '@signatrak/server/audit';
import { EnvelopeEvents } from './envelopes/envelope-events';
import { EnvelopeScheduler } from './jobs/envelope-scheduler';
import { SealingModule } from '@signatrak/server/sealing';
import { NotificationsModule } from '@signatrak/server/notifications';
import { SealingScheduler } from './jobs/sealing-scheduler';
import { NotificationsCleanup } from './jobs/notifications-cleanup';
import { NotificationsResolver } from './notifications/notifications.resolver';
import { AccountResolver } from './account/account.resolver';
import { OrganizationResolver } from './organization/organization.resolver';
import { TemplatesResolver } from './templates/templates.resolver';
import { IntegrationsModule } from '@signatrak/server/integrations';
import { DevelopersResolver } from './developers/developers.resolver';
import { IntegrationsCleanup } from './jobs/integrations-cleanup';
import { WebhooksScheduler } from './jobs/webhooks-scheduler';

const isProduction = process.env['NODE_ENV'] === 'production';

/** Max nesting: envelope → documents → fields → recipient … (tech-stack guardrail). */
const MAX_QUERY_DEPTH = 8;

@Module({
  imports: [
    CoreModule,
    AuthModule,
    EnvelopesModule,
    AuditModule,
    // FRD-08: API key management for Organización > Desarrolladores.
    IntegrationsModule.register({ envelopes: [EnvelopesModule] }),
    // The logo file, copied next to the bundle by webpack (never retyped).
    SealingModule.register({
      logoSvg: () =>
        readFileSync(join(__dirname, 'assets/logos/signatrak-horizontal-color.svg'), 'utf8'),
    }),
    // FRD-07: this app runs the worker that sends queued notifications (main.ts).
    NotificationsModule.register({
      logoSvg: () =>
        readFileSync(join(__dirname, 'assets/logos/signatrak-horizontal-color.svg'), 'utf8'),
    }),
    ScheduleModule.forRoot(),
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [SERVER_ENV],
      useFactory: (env: ServerEnv) => ({
        autoSchemaFile: join(process.cwd(), 'apps/api-graphql/schema.gql'),
        sortSchema: true,
        // Internal API: no introspection or sandbox in production (tech-stack guardrail).
        introspection: !isProduction,
        graphiql: !isProduction,
        validationRules: [depthLimit(MAX_QUERY_DEPTH)],
        subscriptions: {
          'graphql-ws': {
            path: '/graphql',
            // FR-01-016: a socket that brings the session cookie must come from the web app.
            onConnect: ({ extra }: { extra: unknown }) => {
              const request = (extra as { request?: { headers: RequestHeaders } }).request;
              return !isCrossSiteWrite('POST', request?.headers ?? {}, env.WEB_ORIGIN);
            },
          },
        },
        context: createGqlContext,
        formatError: (formatted) => formatGraphqlError(formatted, isProduction),
      }),
    }),
  ],
  controllers: [HealthController],
  providers: [
    ComplexityPlugin,
    AccountResolver,
    OrganizationResolver,
    DevelopersResolver,
    TemplatesResolver,
    EnvelopesResolver,
    RecipientResolver,
    EnvelopeMutationsResolver,
    NotificationsResolver,
    EnvelopeEvents,
    EnvelopeScheduler,
    SealingScheduler,
    NotificationsCleanup,
    IntegrationsCleanup,
    WebhooksScheduler,
  ],
})
export class AppModule {}
