import { Module } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { VerificationService } from './verification.service';

/** FR-06-052..055: public verification lookups, for the REST app. */
@Module({
  imports: [AuditModule],
  providers: [VerificationService],
  exports: [VerificationService],
})
export class VerificationModule {}
