import { randomUUID } from 'node:crypto';
import { Body, Controller, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ActorGuard,
  CurrentActor,
  SERVER_ENV,
  StorageService,
  uploadKey,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import { CreateUploadDto, UploadTicketDto } from './uploads.dto';

/**
 * FR-03-002: the browser uploads PDFs straight to object storage through a
 * presigned URL. The type is checked again by content (magic bytes) when the
 * file is registered as a document, never trusted from the extension.
 */
@ApiTags('uploads')
@ApiCookieAuth('session')
@UseGuards(ActorGuard)
@Controller('uploads')
export class UploadsController {
  constructor(
    private readonly storage: StorageService,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
  ) {}

  @Post()
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiCreatedResponse({ type: UploadTicketDto })
  async create(
    @CurrentActor() actor: Actor,
    @Body() body: CreateUploadDto,
  ): Promise<UploadTicketDto> {
    const uploadId = randomUUID();
    const url = await this.storage.presignUpload(
      uploadKey(actor.organizationId, uploadId),
      body.contentType,
      body.sizeBytes,
    );
    return { uploadId, url, method: 'PUT', expiresIn: this.env.PRESIGNED_URL_TTL_SECONDS };
  }
}
