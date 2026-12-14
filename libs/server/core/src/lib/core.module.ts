import { Global, Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import { createDatabase, type DatabaseHandle } from '@signatrak/server/db';
import { loadServerEnv, type ServerEnv } from './config';
import { DATABASE, SERVER_ENV } from './tokens';
import { StorageService } from './storage.service';
import { ActorGuard } from './actor.guard';
import { LoggingNotifier, Notifier } from './notifier';
import { SigningLinks } from './signing-links';
import { DatabaseSealingQueue, SealingQueue } from './ports';

const DATABASE_HANDLE = Symbol('DATABASE_HANDLE');

/** Config, database and storage, shared by every API app. Import once in AppModule. */
@Global()
@Module({
  providers: [
    { provide: SERVER_ENV, useFactory: () => loadServerEnv() },
    {
      provide: DATABASE_HANDLE,
      inject: [SERVER_ENV],
      useFactory: (env: ServerEnv) => createDatabase(env.DATABASE_URL),
    },
    {
      provide: DATABASE,
      inject: [DATABASE_HANDLE],
      useFactory: (handle: DatabaseHandle) => handle.db,
    },
    StorageService,
    ActorGuard,
    SigningLinks,
    { provide: Notifier, useFactory: () => new LoggingNotifier() },
    { provide: SealingQueue, useClass: DatabaseSealingQueue },
  ],
  exports: [SERVER_ENV, DATABASE, StorageService, ActorGuard, Notifier, SigningLinks, SealingQueue],
})
export class CoreModule implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_HANDLE) private readonly handle: DatabaseHandle) {}

  async onApplicationShutdown(): Promise<void> {
    await this.handle.pool.end();
  }
}
