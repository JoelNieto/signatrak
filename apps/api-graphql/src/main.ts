import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { refuseCrossSiteWrites, SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import { NotificationWorker } from '@signatrak/server/notifications';
import { AppModule } from './app/app.module';
import { serveEmailPreview } from './app/dev/email-preview';

async function bootstrap() {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: rely on the real environment.
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  // Saved signature images arrive as base64 (FR-01-051): up to 2 MB decoded (BR-04-08).
  app.useBodyParser('json', { limit: '3mb' });
  app.enableShutdownHooks();

  // `node main.js --emit-schema` writes schema.gql (for codegen) and exits.
  if (process.argv.includes('--emit-schema')) {
    await app.init();
    await app.close();
    Logger.log('GraphQL schema written to apps/api-graphql/schema.gql');
    return;
  }

  // FR-07-002: send queued notifications (JOBS_ENABLED=false keeps an instance out).
  await app.get(NotificationWorker).start();

  const env = app.get<ServerEnv>(SERVER_ENV);
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });
  // FR-01-016: cookie-carrying requests that change state must come from the web app.
  app.use(refuseCrossSiteWrites(env.WEB_ORIGIN));
  // FR-07-016: every email with sample data, for development only.
  if (env.NODE_ENV !== 'production') serveEmailPreview(app, env);
  const port = Number(process.env['GRAPHQL_PORT'] ?? 3000);
  await app.listen(port);

  // Set when Nx waits for this server to be ready
  if (process.env['NX_READY_SIGNAL_SOCKET']) {
    try {
      const load = new Function('s', 'return import(s)') as (
        s: string,
      ) => Promise<{ emitReadySignal(server: unknown): boolean }>;
      (await load('@nx/js/ready-signal')).emitReadySignal(app.getHttpServer());
    } catch {
      // @nx/js isn't installed
    }
  }
  Logger.log(`GraphQL API on http://localhost:${port}/graphql`);
}

void bootstrap();
