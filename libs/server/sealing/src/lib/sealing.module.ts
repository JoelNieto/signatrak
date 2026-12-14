import { Module, type DynamicModule } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { SEAL_LOGO_SVG, SealingService } from './sealing.service';
import { SealKeys } from './seal-keys.provider';

/**
 * FRD-06 sealing. The importing app passes the logo file it bundles (the
 * certificate draws it; it is never retyped) and runs `SealingService.runDue`
 * on a timer.
 */
@Module({})
export class SealingModule {
  static register(options: { logoSvg: () => string }): DynamicModule {
    return {
      module: SealingModule,
      imports: [AuditModule],
      providers: [
        SealingService,
        SealKeys,
        { provide: SEAL_LOGO_SVG, useFactory: options.logoSvg },
      ],
      exports: [SealingService, SealKeys],
    };
  }
}
