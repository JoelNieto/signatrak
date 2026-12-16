import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from '@signatrak/server/auth';
import { CoreModule } from '@signatrak/server/core';
import { NotificationsModule } from '@signatrak/server/notifications';
import { EnvelopesModule } from '@signatrak/server/envelopes';
import { SigningModule } from '@signatrak/server/signing';
import { VerificationModule } from '@signatrak/server/sealing';
import { HealthController } from './common/health.controller';
import { UploadsController } from './uploads/uploads.controller';
import { DocumentsController } from './documents/documents.controller';
import { TemplateDocumentsController } from './templates/template-documents.controller';
import { FlatPreviewController } from './previews/flat-preview.controller';
import { MemberSigningController, SigningController } from './signing/signing.controller';
import { ResendWebhookController } from './webhooks/resend-webhook.controller';
import { SealedFilesController } from './sealed/sealed-files.controller';
import { VerifyController } from './verify/verify.controller';
import { SessionController } from './session/session.controller';
import { InvitationsController } from './invitations/invitations.controller';
import { OrganizationController } from './organization/organization.controller';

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
    // Default limit; endpoints tighten it with @Throttle (FRD-08 per-endpoint limits).
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
  ],
  controllers: [
    HealthController,
    ResendWebhookController,
    UploadsController,
    DocumentsController,
    TemplateDocumentsController,
    FlatPreviewController,
    SigningController,
    MemberSigningController,
    SealedFilesController,
    VerifyController,
    SessionController,
    InvitationsController,
    OrganizationController,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
