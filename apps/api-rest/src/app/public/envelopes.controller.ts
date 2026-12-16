import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Redirect,
  Req,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiFoundResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, type Actor } from '@signatrak/server/core';
import type { EnvelopeRow } from '@signatrak/server/db';
import {
  DraftEditorService,
  EnvelopeLifecycleService,
  PublicEnvelopesService,
  sendKeyFor,
  type PublicEnvelopeFilter,
} from '@signatrak/server/envelopes';
import {
  CountsAsCreation,
  PublicApi,
  ProblemDetailsDto,
  RequireScopes,
} from '@signatrak/server/integrations';
import { pageLimit, type EnvelopeStatus } from '@signatrak/shared/domain';
import type { HttpRequestLike } from '../signing/signer-http';
import {
  AuditTrailDto,
  CorrectRecipientDto,
  CreateEnvelopeDto,
  EnvelopeDto,
  EnvelopeListDto,
  EnvelopeListQueryDto,
  ExtendEnvelopeDto,
  RecipientDto,
  RemindResultDto,
  UpdateEnvelopeDto,
  VoidEnvelopeDto,
} from './envelopes.dto';
import { auditEventObject, envelopeObject, recipientObject } from './public-objects';

const IDEMPOTENCY_HEADER = {
  name: 'Idempotency-Key',
  required: false,
  description:
    'Hasta 255 caracteres. Repetir la llamada con la misma clave devuelve la primera respuesta (FR-08-064).',
};

function requestInfo(req: HttpRequestLike) {
  const userAgent = req.headers['user-agent'];
  return {
    ip: req.ip ?? req.socket?.remoteAddress ?? null,
    userAgent: Array.isArray(userAgent) ? userAgent[0] : (userAgent ?? null),
  };
}

/**
 * FRD-08 "Endpoints": envelopes. Thin transport over the envelopes lib; the
 * rules are the app's own (BR-08-04).
 */
@ApiTags('Sobres')
@PublicApi()
@Controller('envelopes')
export class PublicEnvelopesController {
  constructor(
    private readonly envelopes: PublicEnvelopesService,
    private readonly drafts: DraftEditorService,
    private readonly lifecycle: EnvelopeLifecycleService,
  ) {}

  private async objects(actor: Actor, rows: EnvelopeRow[]): Promise<EnvelopeDto[]> {
    const [parts, names] = await Promise.all([
      this.envelopes.parts(
        actor,
        rows.map((r) => r.id),
      ),
      this.envelopes.senderNames(rows.map((r) => r.senderId)),
    ]);
    return rows.map((r) =>
      envelopeObject(
        r,
        parts.get(r.id) ?? { documents: [], recipients: [], senderFields: [] },
        names.get(r.senderId) ?? '',
      ),
    );
  }

  private async object(actor: Actor, row: EnvelopeRow): Promise<EnvelopeDto> {
    const [one] = await this.objects(actor, [row]);
    return one;
  }

  @Post()
  @RequireScopes('envelopes:write')
  @CountsAsCreation()
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOperation({
    summary: 'Crear un sobre desde una plantilla',
    description:
      'Copia una plantilla compartida en un borrador, con una persona por rol y los valores de los campos del remitente. Con `send: true` lo envía en la misma llamada; si no se puede enviar, no queda ningún borrador (BR-08-02, BR-08-04).',
  })
  @ApiCreatedResponse({ type: EnvelopeDto })
  @ApiUnprocessableEntityResponse({
    type: ProblemDetailsDto,
    description:
      'Rol o campo desconocido, valor inválido o, con `send`, cannotSend con la lista de problemas',
  })
  async create(
    @CurrentActor() actor: Actor,
    @Body() body: CreateEnvelopeDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<EnvelopeDto> {
    const row = await this.envelopes.create(actor, {
      templateId: body.templateId,
      fills: body.recipients.map((r) => ({
        key: r.role,
        name: r.name,
        email: r.email,
        phone: r.phone,
      })),
      fields: body.fields?.map((f) => ({ key: f.key, value: f.value ?? null })),
      metadata: body.metadata,
      confirmSignerAndCopy: body.confirmSignerAndCopy,
      settings: {
        title: body.title,
        subject: body.subject,
        message: body.message,
        expiryDays: body.expiresInDays,
        reminderEnabled: body.reminders,
        reminderIntervalDays: body.reminderIntervalDays,
      },
      send: body.send,
      idempotencyKey,
    });
    return this.object(actor, row);
  }

  @Get()
  @RequireScopes('envelopes:read')
  @ApiOperation({
    summary: 'Listar sobres',
    description:
      'Los sobres de la organización en el modo de la clave, del más nuevo al más antiguo, con filtros por estado, plantilla, remitente, fechas y metadata.',
  })
  @ApiOkResponse({ type: EnvelopeListDto })
  async list(
    @CurrentActor() actor: Actor,
    @Query() query: EnvelopeListQueryDto,
  ): Promise<EnvelopeListDto> {
    const filter: PublicEnvelopeFilter = {
      statuses: query.status as EnvelopeStatus[] | undefined,
      templateId: query.templateId,
      senderId: query.senderId,
      createdAfter: query.createdAfter ? new Date(query.createdAfter) : undefined,
      updatedAfter: query.updatedAfter ? new Date(query.updatedAfter) : undefined,
    };
    if (query.metadata) {
      const at = query.metadata.indexOf(':');
      filter.metadata = { key: query.metadata.slice(0, at), value: query.metadata.slice(at + 1) };
    }
    const page = await this.envelopes.list(actor, filter, pageLimit(query.limit), query.cursor);
    return { data: await this.objects(actor, page.items), nextCursor: page.nextCursor };
  }

  @Get(':id')
  @RequireScopes('envelopes:read')
  @ApiOperation({
    summary: 'Ver un sobre',
    description: 'Estado, destinatarios y su estado, documentos, campos del remitente y fechas.',
  })
  @ApiOkResponse({ type: EnvelopeDto })
  @ApiNotFoundResponse({
    type: ProblemDetailsDto,
    description: 'notFound (también para el otro modo y otras organizaciones)',
  })
  async get(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<EnvelopeDto> {
    return this.object(actor, await this.envelopes.get(actor, id));
  }

  @Patch(':id')
  @RequireScopes('envelopes:write')
  @ApiOperation({
    summary: 'Editar un borrador',
    description:
      'Título, asunto, mensaje, vencimiento, recordatorios, metadata y campos del remitente.',
  })
  @ApiOkResponse({ type: EnvelopeDto })
  @ApiConflictResponse({ type: ProblemDetailsDto, description: 'envelopeNotDraft: ya se envió' })
  async update(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: UpdateEnvelopeDto,
  ): Promise<EnvelopeDto> {
    const row = await this.envelopes.update(actor, id, {
      title: body.title,
      subject: body.subject,
      message: body.message,
      expiryDays: body.expiresInDays,
      reminderEnabled: body.reminders,
      reminderIntervalDays: body.reminderIntervalDays,
      metadata: body.metadata,
      fields: body.fields?.map((f) => ({ key: f.key, value: f.value ?? null })),
    });
    return this.object(actor, row);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequireScopes('envelopes:write')
  @ApiOperation({
    summary: 'Eliminar un borrador',
    description: 'Solo borradores. Un sobre enviado se anula, nunca se elimina.',
  })
  @ApiNoContentResponse()
  @ApiConflictResponse({ type: ProblemDetailsDto, description: 'envelopeNotDraft' })
  async remove(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<void> {
    await this.drafts.deleteDraft(actor, id);
  }

  @Post(':id/send')
  @HttpCode(200)
  @RequireScopes('envelopes:write')
  @CountsAsCreation()
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOperation({
    summary: 'Enviar un borrador',
    description: 'Hace las mismas comprobaciones que la aplicación (FR-03-041).',
  })
  @ApiOkResponse({ type: EnvelopeDto })
  @ApiUnprocessableEntityResponse({
    type: ProblemDetailsDto,
    description: 'cannotSend, con la lista de problemas',
  })
  async send(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<EnvelopeDto> {
    const { envelope } = await this.lifecycle.send(actor, id, sendKeyFor(idempotencyKey));
    return this.object(actor, envelope);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequireScopes('envelopes:write')
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOperation({
    summary: 'Anular un sobre',
    description:
      'Los enlaces dejan de funcionar y los destinatarios notificados reciben el motivo (FR-03-055).',
  })
  @ApiOkResponse({ type: EnvelopeDto })
  async void(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: VoidEnvelopeDto,
  ): Promise<EnvelopeDto> {
    return this.object(actor, await this.lifecycle.void(actor, id, body.reason));
  }

  @Post(':id/remind')
  @HttpCode(200)
  @RequireScopes('envelopes:write')
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOperation({
    summary: 'Recordar a los firmantes',
    description:
      'Envía un recordatorio a cada firmante a quien le toca firmar, con los mismos límites que la aplicación (FR-03-052).',
  })
  @ApiOkResponse({ type: RemindResultDto })
  @ApiConflictResponse({ type: ProblemDetailsDto, description: 'nobodyToRemind' })
  async remind(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<RemindResultDto> {
    const reminded = await this.envelopes.remindDue(actor, id);
    return { data: reminded.map(recipientObject) };
  }

  @Post(':id/extend')
  @HttpCode(200)
  @RequireScopes('envelopes:write')
  @ApiHeader(IDEMPOTENCY_HEADER)
  @ApiOperation({
    summary: 'Extender el vencimiento',
    description: 'Una fecha posterior, hasta 120 días desde hoy (FR-03-054).',
  })
  @ApiOkResponse({ type: EnvelopeDto })
  async extend(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: ExtendEnvelopeDto,
  ): Promise<EnvelopeDto> {
    return this.object(actor, await this.lifecycle.extendExpiry(actor, id, body.expiresOn));
  }

  @Patch(':id/recipients/:recipientId')
  @RequireScopes('envelopes:write')
  @ApiOperation({
    summary: 'Corregir un destinatario',
    description:
      'Nombre, correo o teléfono. En un sobre enviado, el enlace anterior deja de funcionar (FR-03-053).',
  })
  @ApiOkResponse({ type: RecipientDto })
  @ApiConflictResponse({
    type: ProblemDetailsDto,
    description: 'recipientNotCorrectable: ya firmó o rechazó',
  })
  async correctRecipient(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('recipientId') recipientId: string,
    @Body() body: CorrectRecipientDto,
  ): Promise<RecipientDto> {
    return recipientObject(await this.envelopes.correctRecipient(actor, id, recipientId, body));
  }

  @Get(':id/audit-trail')
  @RequireScopes('envelopes:read')
  @ApiOperation({
    summary: 'Ver el registro de auditoría',
    description: 'Los eventos del sobre, del más antiguo al más nuevo, tal como los guarda FRD-06.',
  })
  @ApiOkResponse({ type: AuditTrailDto })
  async auditTrail(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<AuditTrailDto> {
    const rows = await this.envelopes.auditTrail(actor, id);
    return { data: rows.map(auditEventObject) };
  }

  @Get(':id/documents/:documentId')
  @Redirect()
  @RequireScopes('envelopes:read')
  @ApiOperation({
    summary: 'Descargar un documento original',
    description:
      'Redirige (302) a un enlace firmado de corta duración. El PDF sellado está en `/v1/envelopes/{id}/download`.',
  })
  @ApiFoundResponse({ description: 'Location: enlace firmado del archivo' })
  async document(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Req() req: HttpRequestLike,
  ) {
    const url = await this.envelopes.originalDocumentUrl(actor, id, documentId, requestInfo(req));
    return { url, statusCode: 302 };
  }
}
