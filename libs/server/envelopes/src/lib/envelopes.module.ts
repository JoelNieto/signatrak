import { Module } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { DraftEditorService } from './draft-editor.service';
import { EnvelopesService } from './envelopes.service';
import { EnvelopeLifecycleService } from './envelope-lifecycle.service';

@Module({
  imports: [AuditModule],
  providers: [EnvelopesService, DraftEditorService, EnvelopeLifecycleService],
  exports: [EnvelopesService, DraftEditorService, EnvelopeLifecycleService],
})
export class EnvelopesModule {}
