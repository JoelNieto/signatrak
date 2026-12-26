import { DynamicModule, Module, type ModuleMetadata } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { SignerAccess } from './signer-access';
import { SignerIdentityService } from './signer-identity.service';
import { SignerDocumentService } from './signer-document.service';
import { SignerCompletionService } from './signer-completion.service';
import { RememberedSignatures } from './remembered-signatures';
import { SignerCopyService } from './signer-copy.service';

const services = [
  SignerAccess,
  RememberedSignatures,
  SignerIdentityService,
  SignerDocumentService,
  SignerCompletionService,
  SignerCopyService,
];

/**
 * FRD-04 signer ceremony services. Needs CoreModule (global) in the app, and a
 * module providing RoutingTurns (the envelopes lib's EnvelopesModule), passed
 * by the app so this lib does not depend on another feature lib.
 */
@Module({})
export class SigningModule {
  static register(options: { routing: NonNullable<ModuleMetadata['imports']> }): DynamicModule {
    return {
      module: SigningModule,
      imports: [AuditModule, ...options.routing],
      providers: services,
      exports: services,
    };
  }
}
