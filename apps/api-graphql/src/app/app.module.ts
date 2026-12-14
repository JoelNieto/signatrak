import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ScheduleModule } from '@nestjs/schedule';
import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import depthLimit from 'graphql-depth-limit';
import { CoreModule } from '@signatrak/server/core';
import { EnvelopesModule } from '@signatrak/server/envelopes';
import { HealthController } from './common/health.controller';
import { ComplexityPlugin } from './common/complexity.plugin';
import { createGqlContext } from './common/gql-context';
import { formatGraphqlError } from './common/format-error';
import { EnvelopesResolver } from './envelopes/envelopes.resolver';
import { EnvelopeMutationsResolver } from './envelopes/envelope-mutations.resolver';
import { AuditModule } from '@signatrak/server/audit';
import { EnvelopeEvents } from './envelopes/envelope-events';
import { EnvelopeScheduler } from './jobs/envelope-scheduler';
import { SealingModule } from '@signatrak/server/sealing';
import { SealingScheduler } from './jobs/sealing-scheduler';

const isProduction = process.env['NODE_ENV'] === 'production';

/** Max nesting: envelope → documents → fields → recipient … (tech-stack guardrail). */
const MAX_QUERY_DEPTH = 8;

@Module({
  imports: [
    CoreModule,
    EnvelopesModule,
    AuditModule,
    // The logo file, copied next to the bundle by webpack (never retyped).
    SealingModule.register({
      logoSvg: () =>
        readFileSync(join(__dirname, 'assets/logos/signatrak-horizontal-color.svg'), 'utf8'),
    }),
    ScheduleModule.forRoot(),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: join(process.cwd(), 'apps/api-graphql/schema.gql'),
      sortSchema: true,
      // Internal API: no introspection or sandbox in production (tech-stack guardrail).
      introspection: !isProduction,
      graphiql: !isProduction,
      validationRules: [depthLimit(MAX_QUERY_DEPTH)],
      subscriptions: {
        'graphql-ws': {
          path: '/graphql',
        },
      },
      context: createGqlContext,
      formatError: (formatted) => formatGraphqlError(formatted, isProduction),
    }),
  ],
  controllers: [HealthController],
  providers: [
    ComplexityPlugin,
    EnvelopesResolver,
    EnvelopeMutationsResolver,
    EnvelopeEvents,
    EnvelopeScheduler,
    SealingScheduler,
  ],
})
export class AppModule {}
