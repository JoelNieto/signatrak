import { Module } from '@nestjs/common';
import { EnvelopeSnapshots, RoutingTurns } from '@signatrak/server/core';
import { AuditModule } from '@signatrak/server/audit';
import { DraftEditorService } from './draft-editor.service';
import { EnvelopesService } from './envelopes.service';
import { EnvelopeLifecycleService } from './envelope-lifecycle.service';
import { DocumentsService } from './documents.service';
import { EnvelopeJobsService } from './envelope-jobs.service';
import { AuditExportService } from './audit-export.service';
import { SealedFilesService } from './sealed-files.service';
import { FlatPreviewService } from './flat-preview.service';
import { TemplatesService } from './templates/templates.service';
import { TemplateUseService } from './templates/template-use.service';
import { PublicEnvelopesService } from './public-envelopes.service';

@Module({
  imports: [AuditModule],
  providers: [
    EnvelopesService,
    DraftEditorService,
    EnvelopeLifecycleService,
    DocumentsService,
    EnvelopeJobsService,
    SealedFilesService,
    AuditExportService,
    FlatPreviewService,
    TemplatesService,
    TemplateUseService,
    PublicEnvelopesService,
    // The signing flow moves routing forward after each signature (FR-04-042).
    { provide: RoutingTurns, useExisting: EnvelopeLifecycleService },
    // FRD-08: webhook payloads carry the envelope as the public API shows it.
    { provide: EnvelopeSnapshots, useExisting: PublicEnvelopesService },
  ],
  exports: [
    RoutingTurns,
    EnvelopeSnapshots,
    EnvelopesService,
    DraftEditorService,
    EnvelopeLifecycleService,
    DocumentsService,
    EnvelopeJobsService,
    SealedFilesService,
    AuditExportService,
    FlatPreviewService,
    TemplatesService,
    TemplateUseService,
    PublicEnvelopesService,
  ],
})
export class EnvelopesModule {}
