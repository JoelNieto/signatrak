import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AUTH_BASE_PATH, BETTER_AUTH, type Auth } from '@signatrak/server/auth';
import { refuseCrossSiteWrites, SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import { API_KEY_SECURITY, requestIds } from '@signatrak/server/integrations';
import { looksLikeApiKey } from '@signatrak/shared/domain';
import { toNodeHandler } from 'better-auth/node';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app/app.module';

/** The one Express method used here, typed without pulling in @types/express. */
interface NodeRouter {
  all(path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown): void;
}

async function bootstrap() {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: rely on the real environment.
  }

  // Better Auth reads the raw body itself, so the JSON parser is added after its route.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
    // FR-07-020: the Resend webhook signature covers the raw body.
    rawBody: true,
  });
  const env = app.get<ServerEnv>(SERVER_ENV);
  // FR-08-066: every response carries X-Request-Id.
  app.use(requestIds());
  // FR-08-068: API keys are for servers; a request carrying one gets no CORS headers.
  app.enableCors((req: IncomingMessage, callback) => {
    const auth = req.headers['authorization'] ?? '';
    const apiKey = looksLikeApiKey(auth.replace(/^Bearer\s+/i, ''));
    callback(null, apiKey ? { origin: false } : { origin: env.WEB_ORIGIN, credentials: true });
  });
  // FR-01-016: cookie-carrying writes must come from the web app.
  app.use(refuseCrossSiteWrites(env.WEB_ORIGIN));
  // FRD-01: sign-up, sign-in, sessions, second factor and reset (Better Auth).
  (app.getHttpAdapter().getInstance() as NodeRouter).all(
    `${AUTH_BASE_PATH}/*splat`,
    toNodeHandler(app.get<Auth>(BETTER_AUTH)),
  );
  // Adopted signature images arrive as base64 JSON: up to 2 MB decoded (BR-04-08).
  app.useBodyParser('json', { limit: '3mb' });
  app.enableShutdownHooks();
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );

  const openApi = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('SignaTrak API')
      .setDescription('Public REST API: envelopes, files, signer ceremony and webhooks (FRD-08).')
      .setVersion('1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          description: 'Clave de API: stk_live_… o stk_test_… (FR-08-005)',
        },
        API_KEY_SECURITY,
      )
      .addCookieAuth('st.session_token', { type: 'apiKey', in: 'cookie' }, 'session')
      .build(),
  );

  // `node main.js --emit-openapi` writes openapi.json (for SDK generation) and exits.
  if (process.argv.includes('--emit-openapi')) {
    const out = join(process.cwd(), 'apps/api-rest/openapi.json');
    writeFileSync(out, `${JSON.stringify(openApi, null, 2)}\n`);
    await app.close();
    Logger.log(`OpenAPI document written to ${out}`);
    return;
  }

  SwaggerModule.setup('docs', app, openApi);
  const port = Number(process.env['REST_PORT'] ?? 3001);
  await app.listen(port);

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
  Logger.log(`REST API on http://localhost:${port}/v1 — docs at /docs`);
}

void bootstrap();
