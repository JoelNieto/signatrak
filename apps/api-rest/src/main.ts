import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AUTH_BASE_PATH, BETTER_AUTH, type Auth } from '@signatrak/server/auth';
import { refuseCrossSiteWrites, SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import {
  API_KEY_SECURITY,
  publicOpenApi,
  requestIds,
  type OpenApiDocument,
} from '@signatrak/server/integrations';
import { looksLikeApiKey } from '@signatrak/shared/domain';
import { toNodeHandler } from 'better-auth/node';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app/app.module';

/** The one Express method used here, typed without pulling in @types/express. */
interface NodeRouter {
  all(path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown): void;
  get(path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown): void;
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
      .setTitle('API de SignaTrak')
      .setDescription(
        'Crea sobres desde plantillas, síguelos hasta el final y descarga los PDF sellados. Las guías están en /docs.',
      )
      .setVersion('1.0')
      .addTag('Cuenta', 'La clave en uso y su configuración.')
      .addTag('Plantillas', 'Plantillas compartidas de la organización, de solo lectura.')
      .addTag('Sobres', 'Crear, enviar, seguir y descargar sobres.')
      .addTag(
        'Webhooks',
        'Avisos firmados a tu servidor cuando cambia un sobre. El cuerpo de cada aviso es el esquema WebhookEventDto; la guía está en /docs/webhooks.',
      )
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

  // FR-08-067: the public document has only the routes an API key may call.
  const publicDoc = publicOpenApi(openApi as unknown as OpenApiDocument, {
    schemas: ['WebhookEventDto'],
  });

  // `node main.js --emit-openapi` writes openapi.json (whole API, for the web
  // app's types) and openapi.public.json (FRD-08 reference), then exits.
  if (process.argv.includes('--emit-openapi')) {
    const dir = join(process.cwd(), 'apps/api-rest');
    writeFileSync(join(dir, 'openapi.json'), `${JSON.stringify(openApi, null, 2)}\n`);
    writeFileSync(join(dir, 'openapi.public.json'), `${JSON.stringify(publicDoc, null, 2)}\n`);
    await app.close();
    Logger.log(`OpenAPI documents written to ${dir}`);
    return;
  }

  (app.getHttpAdapter().getInstance() as NodeRouter).get(
    '/v1/openapi.json',
    (_req: IncomingMessage, res: ServerResponse) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.end(JSON.stringify(publicDoc));
    },
  );
  // The whole API, app routes included, for local development only; the
  // public reference is the web app's /docs/api (FR-08-067).
  if (env.NODE_ENV !== 'production') SwaggerModule.setup('internal/docs', app, openApi);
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
  Logger.log(`REST API on http://localhost:${port}/v1 — OpenAPI at /v1/openapi.json`);
}

void bootstrap();
