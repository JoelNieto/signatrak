import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { accountEmailSamples } from '@signatrak/server/auth';
import type { ServerEnv } from '@signatrak/server/core';
import { adminNoticeSamples } from '@signatrak/server/integrations';
import {
  emailPreviewPage,
  envelopeEmailSamples,
  SIGNATRAK_EMAIL_LOGO,
  signatrakLogoImage,
  type EmailLogo,
} from '@signatrak/server/notifications';

/** The one Express method used here, typed without pulling in @types/express. */
interface NodeRouter {
  get(path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown): void;
}

/** FR-07-016: GET /dev/correos. The caller leaves it out in production. */
export function serveEmailPreview(
  app: NestExpressApplication,
  env: Pick<ServerEnv, 'WEB_ORIGIN'>,
): void {
  const logoFile = app.get<() => Promise<EmailLogo | null>>(SIGNATRAK_EMAIL_LOGO);
  (app.getHttpAdapter().getInstance() as NodeRouter).get('/dev/correos', async (_req, res) => {
    const logo = await logoFile();
    const image = logo ? signatrakLogoImage(logo) : null;
    const page = emailPreviewPage(
      [
        { title: 'FRD-07', samples: envelopeEmailSamples(env.WEB_ORIGIN, image) },
        { title: 'FRD-01, FRD-02', samples: accountEmailSamples(env.WEB_ORIGIN) },
        { title: 'FRD-08', samples: adminNoticeSamples(env.WEB_ORIGIN) },
      ],
      new Map(logo && image ? [[image.contentId, logo.png]] : []),
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(page);
  });
}
