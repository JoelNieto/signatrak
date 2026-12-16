import { Controller, Get, Header, Param, StreamableFile, UseGuards } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiExcludeEndpoint,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProduces,
  ApiCookieAuth,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { FlatPreviewService, type FlatPreview } from '@signatrak/server/envelopes';

/** RFC 6266: an ASCII fallback plus the UTF-8 name. */
function inline(preview: FlatPreview): StreamableFile {
  const ascii = preview.fileName
    .normalize('NFD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/"/g, '');
  return new StreamableFile(Buffer.from(preview.bytes), {
    type: 'application/pdf',
    disposition: `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(preview.fileName)}`,
  });
}

/**
 * FR-03-028, BR-03-14: a document of a draft or template as the sealed copy
 * will print it, with sample values, outlines and «Vista previa: sin validez».
 * Made per request and never stored.
 */
@ApiTags('documents')
@ApiCookieAuth('session')
@UseGuards(ActorGuard)
@Controller()
export class FlatPreviewController {
  constructor(private readonly previews: FlatPreviewService) {}

  @Get('envelopes/:id/documents/:documentId/preview')
  @Header('Cache-Control', 'no-store')
  // Flattening is CPU-bound, like document processing.
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'The PDF preview' })
  @ApiConflictResponse({ description: 'reason envelopeNotDraft: only before sending' })
  @ApiNotFoundResponse()
  async envelope(
    @CurrentActor() actor: Actor,
    @Param('id') envelopeId: string,
    @Param('documentId') documentId: string,
  ): Promise<StreamableFile> {
    return inline(await this.previews.envelopeDocument(actor, envelopeId, documentId));
  }

  /** App only for now: templates join the public API with FRD-08. */
  @Get('templates/:id/documents/:documentId/preview')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiExcludeEndpoint()
  async template(
    @CurrentActor() actor: Actor,
    @Param('id') templateId: string,
    @Param('documentId') documentId: string,
  ): Promise<StreamableFile> {
    return inline(await this.previews.templateDocument(actor, templateId, documentId));
  }
}
