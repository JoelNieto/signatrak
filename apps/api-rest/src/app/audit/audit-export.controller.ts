import { Controller, Get, Header, Param, StreamableFile, UseGuards } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { AuditExportService } from '@signatrak/server/envelopes';

/** FR-06-006: "Exportar CSV" in the Auditoría section. API keys read `audit-trail` instead. */
@ApiTags('envelopes')
@Controller('envelopes')
@UseGuards(ActorGuard)
export class AuditExportController {
  constructor(private readonly exports: AuditExportService) {}

  @Get(':id/audit.csv')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Audit trail of an envelope as CSV' })
  @ApiProduces('text/csv')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiUnauthorizedResponse({ description: 'No valid session' })
  @ApiForbiddenResponse({ description: 'Only the sender, Admins and Owners (XR-04)' })
  @ApiNotFoundResponse()
  async csv(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<StreamableFile> {
    const { fileName, csv } = await this.exports.csv(actor, id);
    return new StreamableFile(Buffer.from(csv, 'utf8'), {
      type: 'text/csv; charset=utf-8',
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    });
  }
}
