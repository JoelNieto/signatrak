import { Body, Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiExcludeController,
  ApiNotFoundResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { TemplatesService } from '@signatrak/server/envelopes';
import { RegisterDocumentDto } from '../documents/documents.dto';
import { RegisteredTemplateDocumentDto } from './template-documents.dto';

/**
 * FR-05-001: adds an uploaded PDF to a template. App only for now: templates
 * join the public API with FRD-08.
 */
@ApiExcludeController()
@UseGuards(ActorGuard)
@Controller()
export class TemplateDocumentsController {
  constructor(private readonly templates: TemplatesService) {}

  @Post('templates/:id/documents')
  @HttpCode(201)
  // Processing is CPU-bound, as for envelope documents.
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiCreatedResponse({ type: RegisteredTemplateDocumentDto })
  @ApiUnprocessableEntityResponse()
  @ApiNotFoundResponse()
  async register(
    @CurrentActor() actor: Actor,
    @Param('id') templateId: string,
    @Body() body: RegisterDocumentDto,
  ): Promise<RegisteredTemplateDocumentDto> {
    const d = await this.templates.addDocument(actor, templateId, body);
    return {
      document: { id: d.id, name: d.name, pageCount: d.pageCount ?? 0 },
      warnings: d.hasExistingSignatures ? ['hasSignatures'] : [],
    };
  }
}
