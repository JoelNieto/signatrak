import { Module } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { SignerAccess } from './signer-access';
import { SignerIdentityService } from './signer-identity.service';

/** FRD-04 signer ceremony services. Needs CoreModule (global) in the app. */
@Module({
  imports: [AuditModule],
  providers: [SignerAccess, SignerIdentityService],
  exports: [SignerAccess, SignerIdentityService],
})
export class SigningModule {}
