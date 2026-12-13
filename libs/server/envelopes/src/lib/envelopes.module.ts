import { Module } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { DraftEditorService } from './draft-editor.service';
import { EnvelopesService } from './envelopes.service';

@Module({
  imports: [AuditModule],
  providers: [EnvelopesService, DraftEditorService],
  exports: [EnvelopesService, DraftEditorService],
})
export class EnvelopesModule {}
