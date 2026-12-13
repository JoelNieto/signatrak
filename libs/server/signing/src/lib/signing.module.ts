import { Module } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { SignerAccess } from './signer-access';
import { SignerIdentityService } from './signer-identity.service';
import { SignerDocumentService } from './signer-document.service';

/** FRD-04 signer ceremony services. Needs CoreModule (global) in the app. */
@Module({
  imports: [AuditModule],
  providers: [SignerAccess, SignerIdentityService, SignerDocumentService],
  exports: [SignerAccess, SignerIdentityService, SignerDocumentService],
})
export class SigningModule {}
