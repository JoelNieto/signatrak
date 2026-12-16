import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { CurrentActor, type Actor } from '@signatrak/server/core';
import {
  PublicApi,
  ProblemDetailsDto,
  RequireScopes,
  WebhooksService,
} from '@signatrak/server/integrations';
import { pageLimit } from '@signatrak/shared/domain';
import type { HttpRequestLike } from '../signing/signer-http';
import { PageQueryDto } from './templates.dto';
import {
  CreateWebhookDto,
  deliveryObject,
  UpdateWebhookDto,
  WebhookDeliveryDto,
  WebhookDeliveryListDto,
  WebhookDto,
  WebhookEventDto,
  WebhookListDto,
  WebhookWithSecretDto,
  webhookObject,
} from './webhooks.dto';

function requestInfo(req: HttpRequestLike) {
  const userAgent = req.headers['user-agent'];
  return {
    ip: req.ip ?? req.socket?.remoteAddress ?? null,
    userAgent: Array.isArray(userAgent) ? userAgent[0] : (userAgent ?? null),
  };
}

const NOT_FOUND = {
  type: ProblemDetailsDto,
  description: 'notFound: no existe o es de otra organización',
};

/** FRD-08 "Endpoints": webhook subscriptions (FR-08-040, FR-08-041, FR-08-046). */
@ApiTags('Webhooks')
@ApiExtraModels(WebhookEventDto)
@PublicApi()
@RequireScopes('webhooks:manage')
@Controller('webhooks')
export class PublicWebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Get()
  @ApiOperation({ summary: 'Listar webhooks', description: 'Hasta 10 por organización.' })
  @ApiOkResponse({ type: WebhookListDto })
  async list(@CurrentActor() actor: Actor): Promise<WebhookListDto> {
    return { data: (await this.webhooks.list(actor)).map(webhookObject) };
  }

  @Post()
  @ApiOperation({
    summary: 'Crear un webhook',
    description:
      'La URL debe usar HTTPS y apuntar a una dirección pública. La respuesta trae el secreto de firma (`whsec_…`) una sola vez: guárdalo para verificar los envíos.',
  })
  @ApiCreatedResponse({ type: WebhookWithSecretDto })
  @ApiUnprocessableEntityResponse({
    type: ProblemDetailsDto,
    description:
      'webhookUrlNotHttps, webhookUrlPrivate, webhookUrlUnresolvable, webhookEventUnknown, webhookLimit…',
  })
  async create(
    @CurrentActor() actor: Actor,
    @Body() body: CreateWebhookDto,
    @Req() req: HttpRequestLike,
  ): Promise<WebhookWithSecretDto> {
    const created = await this.webhooks.create(actor, body, requestInfo(req));
    return { ...webhookObject(created.webhook), secret: created.secret };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Ver un webhook' })
  @ApiOkResponse({ type: WebhookDto })
  @ApiNotFoundResponse(NOT_FOUND)
  async get(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<WebhookDto> {
    return webhookObject(await this.webhooks.get(actor, id));
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Cambiar un webhook',
    description:
      'URL, descripción, eventos, modos o estado. Reactivar un webhook desactivado no vuelve a encolar lo perdido; reenvía las entregas que necesites.',
  })
  @ApiOkResponse({ type: WebhookDto })
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiUnprocessableEntityResponse({ type: ProblemDetailsDto })
  async update(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Body() body: UpdateWebhookDto,
    @Req() req: HttpRequestLike,
  ): Promise<WebhookDto> {
    return webhookObject(await this.webhooks.update(actor, id, body, requestInfo(req)));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar un webhook',
    description: 'Borra también su historial de entregas y las pendientes.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse(NOT_FOUND)
  async remove(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Req() req: HttpRequestLike,
  ): Promise<void> {
    await this.webhooks.remove(actor, id, requestInfo(req));
  }

  @Post(':id/test')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Enviar un ping',
    description:
      'Encola un evento `ping` para este webhook, aunque esté desactivado. Sale en segundos; mira el resultado en las entregas.',
  })
  @ApiAcceptedResponse({ type: WebhookDeliveryDto })
  @ApiNotFoundResponse(NOT_FOUND)
  async test(@CurrentActor() actor: Actor, @Param('id') id: string): Promise<WebhookDeliveryDto> {
    return deliveryObject(await this.webhooks.sendTest(actor, id));
  }

  @Post(':id/rotate-secret')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Rotar el secreto',
    description:
      'Devuelve un secreto nuevo, una sola vez. Durante 24 horas cada envío lleva dos firmas, con el secreto nuevo y el anterior, para que cambies el tuyo sin perder eventos.',
  })
  @ApiOkResponse({ type: WebhookWithSecretDto })
  @ApiNotFoundResponse(NOT_FOUND)
  async rotate(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Req() req: HttpRequestLike,
  ): Promise<WebhookWithSecretDto> {
    const rotated = await this.webhooks.rotateSecret(actor, id, requestInfo(req));
    return { ...webhookObject(rotated.webhook), secret: rotated.secret };
  }

  @Get(':id/deliveries')
  @ApiOperation({
    summary: 'Listar entregas',
    description: 'Las entregas de los últimos 30 días, de la más nueva a la más antigua.',
  })
  @ApiOkResponse({ type: WebhookDeliveryListDto })
  @ApiNotFoundResponse(NOT_FOUND)
  async deliveries(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Query() query: PageQueryDto,
  ): Promise<WebhookDeliveryListDto> {
    const page = await this.webhooks.deliveries(actor, id, pageLimit(query.limit), query.cursor);
    return { data: page.items.map(deliveryObject), nextCursor: page.nextCursor };
  }

  @Post(':id/deliveries/:deliveryId/replay')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Reenviar una entrega',
    description:
      'Envía de nuevo el mismo evento, con el mismo `webhook-id` y el mismo cuerpo. Deduplica por `webhook-id` si ya lo procesaste.',
  })
  @ApiAcceptedResponse({ type: WebhookDeliveryDto })
  @ApiNotFoundResponse(NOT_FOUND)
  async replay(
    @CurrentActor() actor: Actor,
    @Param('id') id: string,
    @Param('deliveryId') deliveryId: string,
  ): Promise<WebhookDeliveryDto> {
    return deliveryObject(await this.webhooks.replay(actor, id, deliveryId));
  }
}
