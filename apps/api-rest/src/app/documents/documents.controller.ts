import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Redirect,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiFoundResponse,
  ApiNotFoundResponse,
  ApiCookieAuth,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ActorGuard, CurrentActor, type Actor } from '@signatrak/server/core';
import { DocumentsService } from '@signatrak/server/envelopes';
import { RegisterDocumentDto, RegisteredDocumentDto } from './documents.dto';

/** FRD-03 "API surface" (REST): file transfer for the app and the public API. */
@ApiTags('documents')
@ApiCookieAuth('session')
@UseGuards(ActorGuard)
@Controller()
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  /**
   * Registers an uploaded PDF as a document of a draft and processes it
   * (FR-03-002..005). Refusals come back as 422 with `reason` = an upload.* key.
   */
  @Post('envelopes/:id/documents')
  @HttpCode(201)
  // Processing is CPU-bound: tighter than the default limit.
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @ApiCreatedResponse({ type: RegisteredDocumentDto })
  @ApiUnprocessableEntityResponse({
    description:
      'upload.invalidType, upload.encrypted, upload.corrupt, upload.tooLarge, tooManyDocuments, uploadNotFound',
  })
  @ApiNotFoundResponse()
  async register(
    @CurrentActor() actor: Actor,
    @Param('id') envelopeId: string,
    @Body() body: RegisterDocumentDto,
  ): Promise<RegisteredDocumentDto> {
    const { document: d, warnings } = await this.documents.register(actor, envelopeId, body);
    // Storage keys and tenant ids stay internal.
    return {
      document: {
        id: d.id,
        envelopeId: d.envelopeId,
        name: d.name,
        order: d.order,
        pageCount: d.pageCount ?? 0,
        pages: d.pages ?? [],
        originalHash: d.originalHash ?? '',
        contentHash: d.contentHash ?? '',
        hasExistingSignatures: d.hasExistingSignatures,
      },
      warnings,
    };
  }

  /** FR-03-003: page image for the editor; redirects to a short-lived signed URL (XR-06). */
  @Get('documents/:id/pages/:n')
  @Redirect()
  @ApiFoundResponse({ description: 'Location: signed PNG URL' })
  @ApiNotFoundResponse()
  async pageImage(
    @CurrentActor() actor: Actor,
    @Param('id') documentId: string,
    @Param('n', ParseIntPipe) page: number,
  ) {
    return { url: await this.documents.pageImageUrl(actor, documentId, page), statusCode: 302 };
  }
}
