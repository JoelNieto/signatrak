import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CoreModule } from '@signatrak/server/core';
import { HealthController } from './common/health.controller';
import { UploadsController } from './uploads/uploads.controller';

@Module({
  imports: [
    CoreModule,
    // Default limit; endpoints tighten it with @Throttle (FRD-08 per-endpoint limits).
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
  ],
  controllers: [HealthController, UploadsController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
