import { Module } from '@nestjs/common';
import { AuditModule } from '@signatrak/server/audit';
import { DraftEditorService } from './draft-editor.service';
import { EnvelopesService } from './envelopes.service';
import { EnvelopeLifecycleService } from './envelope-lifecycle.service';
import { DocumentsService } from './documents.service';
import { EnvelopeJobsService } from './envelope-jobs.service';

@Module({
  imports: [AuditModule],
  providers: [
    EnvelopesService,
    DraftEditorService,
    EnvelopeLifecycleService,
    DocumentsService,
    EnvelopeJobsService,
  ],
  exports: [
    EnvelopesService,
    DraftEditorService,
    EnvelopeLifecycleService,
    DocumentsService,
    EnvelopeJobsService,
  ],
})
export class EnvelopesModule {}
