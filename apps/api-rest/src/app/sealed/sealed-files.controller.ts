import { Controller, Get, Param, Query, Redirect, Req, UseGuards } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiFoundResponse,
  ApiNotFoundResponse,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { SEALED_PARTS, SealedFilesService, type SealedPart } from '@signatrak/server/envelopes';
import type { HttpRequestLike } from '../signing/signer-http';

/** FR-03-058, FR-06-050: downloads of a completed envelope's sealed files. */
@ApiTags('envelopes')
@ApiSecurity('apiKey')
@UseGuards(ActorGuard)
@Controller('envelopes')
export class SealedFilesController {
  constructor(private readonly sealedFiles: SealedFilesService) {}

  /** The sealed PDF, the certificate or both as a ZIP; redirects to a short-lived signed URL (XR-06). */
  @Get(':id/download')
  @Redirect()
  @ApiQuery({ name: 'part', enum: SEALED_PARTS, required: false })
  @ApiFoundResponse({ description: 'Location: signed URL of the file' })
  @ApiConflictResponse({ description: 'reason notSealed: sealing has not finished' })
  @ApiNotFoundResponse()
  async download(
    @CurrentActor() actor: Actor,
    @Param('id') envelopeId: string,
    @Req() req: HttpRequestLike,
    @Query('part') part: SealedPart = 'documents',
  ) {
    const userAgent = req.headers['user-agent'];
    const url = await this.sealedFiles.downloadUrl(actor, envelopeId, part, {
      ip: req.ip ?? req.socket?.remoteAddress ?? null,
      userAgent: Array.isArray(userAgent) ? userAgent[0] : (userAgent ?? null),
    });
    return { url, statusCode: 302 };
  }
}
