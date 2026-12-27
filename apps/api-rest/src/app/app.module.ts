import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '@signatrak/server/auth';
import { CoreModule } from '@signatrak/server/core';
import { NotificationsModule } from '@signatrak/server/notifications';
import { EnvelopesModule } from '@signatrak/server/envelopes';
import { SigningModule } from '@signatrak/server/signing';
import { VerificationModule } from '@signatrak/server/sealing';
import { IntegrationsModule } from '@signatrak/server/integrations';
import { HealthController } from './common/health.controller';
import { UploadsController } from './uploads/uploads.controller';
import { DocumentsController } from './documents/documents.controller';
import { TemplateDocumentsController } from './templates/template-documents.controller';
import { FlatPreviewController } from './previews/flat-preview.controller';
import { MemberSigningController, SigningController } from './signing/signing.controller';
import { ResendWebhookController } from './webhooks/resend-webhook.controller';
import { AuditExportController } from './audit/audit-export.controller';
import { SealedFilesController } from './sealed/sealed-files.controller';
import { VerifyController } from './verify/verify.controller';
import { SessionController } from './session/session.controller';
import { InvitationsController } from './invitations/invitations.controller';
import { OrganizationController } from './organization/organization.controller';
import { MeController } from './public/me.controller';
import { PublicTemplatesController } from './public/templates.controller';
import { PublicEnvelopesController } from './public/envelopes.controller';
import { PublicWebhooksController } from './public/webhooks.controller';

@Module({
  imports: [
    CoreModule,
    // FRD-07: signer actions queue notifications here; the GraphQL app sends them.
    NotificationsModule.register(),
    AuthModule,
    EnvelopesModule,
    // The signing flow hands routing to the envelopes lib (FR-04-042).
    SigningModule.register({ routing: [EnvelopesModule] }),
    VerificationModule,
    // FRD-08: API keys, per-key limits, idempotency and problem+json for the public API.
    IntegrationsModule.register({ envelopes: [EnvelopesModule] }),
    // Per-IP default for app and signer routes; public API routes skip it for per-key limits (FR-08-065).
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
  ],
  controllers: [
    HealthController,
    ResendWebhookController,
    UploadsController,
    DocumentsController,
    TemplateDocumentsController,
    FlatPreviewController,
    AuditExportController,
    SigningController,
    MemberSigningController,
    VerifyController,
    SessionController,
    InvitationsController,
    OrganizationController,
    MeController,
    PublicTemplatesController,
    PublicEnvelopesController,
    PublicWebhooksController,
    // Shares GET /v1/envelopes/{id}/download between the app and API keys.
    SealedFilesController,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
