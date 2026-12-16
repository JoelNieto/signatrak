import { Controller, Get, Param, Query, Redirect, Req } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiFoundResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentActor, type Actor } from '@signatrak/server/core';
import { KeyOrSession, ProblemDetailsDto, RequireScopes } from '@signatrak/server/integrations';
import { SEALED_PARTS, SealedFilesService, type SealedPart } from '@signatrak/server/envelopes';
import type { HttpRequestLike } from '../signing/signer-http';

/**
 * FR-03-058, FR-06-050: downloads of a completed envelope's sealed files. The
 * web app (session) and the public API (key with envelopes:read) share this
 * path (FRD-08 "Endpoints").
 */
@ApiTags('Sobres')
@KeyOrSession()
@RequireScopes('envelopes:read')
@Controller('envelopes')
export class SealedFilesController {
  constructor(private readonly sealedFiles: SealedFilesService) {}

  /** The sealed PDF, the certificate or both as a ZIP; redirects to a short-lived signed URL (XR-06). */
  @Get(':id/download')
  @Redirect()
  @ApiOperation({
    summary: 'Descargar el PDF sellado',
    description:
      'El PDF combinado y sellado (`part=documents`), el certificado de finalización (`certificate`) o ambos en un ZIP (`all`). Redirige (302) a un enlace firmado de corta duración.',
  })
  @ApiQuery({ name: 'part', enum: SEALED_PARTS, required: false })
  @ApiFoundResponse({ description: 'Location: enlace firmado del archivo' })
  @ApiConflictResponse({
    type: ProblemDetailsDto,
    description: 'notSealed: el sellado aún no termina',
  })
  @ApiNotFoundResponse({ type: ProblemDetailsDto })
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
