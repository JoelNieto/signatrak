import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CoreModule } from '@signatrak/server/core';
import { EnvelopesModule } from '@signatrak/server/envelopes';
import { SigningModule } from '@signatrak/server/signing';
import { HealthController } from './common/health.controller';
import { UploadsController } from './uploads/uploads.controller';
import { DocumentsController } from './documents/documents.controller';
import { MemberSigningController, SigningController } from './signing/signing.controller';
import { SealedFilesController } from './sealed/sealed-files.controller';

@Module({
  imports: [
    CoreModule,
    EnvelopesModule,
    // The signing flow hands routing to the envelopes lib (FR-04-042).
    SigningModule.register({ routing: [EnvelopesModule] }),
    // Default limit; endpoints tighten it with @Throttle (FRD-08 per-endpoint limits).
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
  ],
  controllers: [
    HealthController,
    UploadsController,
    DocumentsController,
    SigningController,
    MemberSigningController,
    SealedFilesController,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
