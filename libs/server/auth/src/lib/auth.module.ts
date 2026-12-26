import { Global, Module } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { DATABASE, SERVER_ENV, SessionAuthenticator, type ServerEnv } from '@signatrak/server/core';
import type { Database } from '@signatrak/server/db';
import { emailTransportFor } from '@signatrak/server/notifications';
import { AccountEmails } from './account-emails';
import { AccountService } from './account.service';
import { createAuth } from './auth';
import { InvitationAcceptance } from './organizations/invitation-acceptance';
import { OrganizationService } from './organizations/organization.service';
import { SavedSignatureService } from './saved-signature.service';
import { BetterAuthSessions } from './sessions';
import { BETTER_AUTH } from './tokens';

/**
 * FRD-01, FRD-02: Better Auth and the session-based `SessionAuthenticator` that
 * `ActorGuard` uses. Global so the guard in CoreModule can see it.
 */
@Global()
@Module({
  imports: [AuditModule],
  providers: [
    {
      provide: AccountEmails,
      inject: [SERVER_ENV],
      useFactory: (env: ServerEnv) => new AccountEmails(emailTransportFor(env)),
    },
    {
      provide: BETTER_AUTH,
      inject: [DATABASE, SERVER_ENV, AccountEmails],
      useFactory: (db: Database, env: ServerEnv, emails: AccountEmails) =>
        createAuth({ db, env, emails }),
    },
    BetterAuthSessions,
    AccountService,
    SavedSignatureService,
    OrganizationService,
    InvitationAcceptance,
    { provide: SessionAuthenticator, useExisting: BetterAuthSessions },
  ],
  exports: [
    BETTER_AUTH,
    BetterAuthSessions,
    AccountService,
    SavedSignatureService,
    OrganizationService,
    InvitationAcceptance,
    SessionAuthenticator,
    AccountEmails,
  ],
})
export class AuthModule {}
