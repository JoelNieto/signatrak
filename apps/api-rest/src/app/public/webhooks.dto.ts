import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { WebhookDeliveryRow } from '@signatrak/server/db';
import type { WebhookView } from '@signatrak/server/integrations';
import {
  WEBHOOK_DESCRIPTION_MAX,
  WEBHOOK_EVENTS,
  WEBHOOK_MODES,
  WEBHOOK_URL_MAX,
} from '@signatrak/shared/domain';
import { EnvelopeDto, RecipientDto } from './envelopes.dto';

const EVENT_TYPES = [...WEBHOOK_EVENTS, 'ping'];

/** FR-08-040: a subscription. The secret is never returned here. */
export class WebhookDto {
  @ApiProperty({ example: 'webhook' }) object!: 'webhook';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'https://rrhh.empresa.com.pa/signatrak/webhooks' }) url!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Contratos de RRHH' })
  description!: string | null;
  @ApiProperty({
    enum: WEBHOOK_EVENTS,
    isArray: true,
    description: 'Eventos que recibe; vacío significa todos',
  })
  events!: string[];
  @ApiProperty({ enum: WEBHOOK_MODES, isArray: true, description: 'Modos que recibe (D4)' })
  modes!: string[];
  @ApiProperty({
    enum: ['active', 'disabled'],
    description: '`disabled` tras 3 días sin una entrega exitosa, o a mano (FR-08-045)',
  })
  status!: string;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Desde cuándo fallan las entregas',
  })
  failingSince!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) lastSuccessAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) disabledAt!: string | null;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Tras rotar el secreto, el anterior también firma hasta esta fecha (FR-08-041)',
  })
  previousSecretExpiresAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class WebhookWithSecretDto extends WebhookDto {
  @ApiProperty({
    example: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    description: 'El secreto de firma. Solo se muestra esta vez (FR-08-041).',
  })
  secret!: string;
}

export class WebhookListDto {
  @ApiProperty({ type: [WebhookDto] }) data!: WebhookDto[];
}

export class CreateWebhookDto {
  @ApiProperty({
    maxLength: WEBHOOK_URL_MAX,
    example: 'https://rrhh.empresa.com.pa/signatrak/webhooks',
    description: 'HTTPS, con una dirección pública (FR-08-040)',
  })
  @IsString()
  @MaxLength(WEBHOOK_URL_MAX)
  url!: string;

  @ApiPropertyOptional({ maxLength: WEBHOOK_DESCRIPTION_MAX, example: 'Contratos de RRHH' })
  @IsOptional()
  @IsString()
  @MaxLength(WEBHOOK_DESCRIPTION_MAX)
  description?: string;

  @ApiPropertyOptional({
    enum: WEBHOOK_EVENTS,
    isArray: true,
    description: 'Omitido o vacío: todos los eventos',
    example: ['envelope.completed', 'recipient.declined'],
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(WEBHOOK_EVENTS.length)
  @IsString({ each: true })
  events?: string[];

  @ApiPropertyOptional({
    enum: WEBHOOK_MODES,
    isArray: true,
    description: 'Omitido: prueba y real',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(WEBHOOK_MODES.length)
  @IsString({ each: true })
  modes?: string[];
}

export class UpdateWebhookDto {
  @ApiPropertyOptional({ maxLength: WEBHOOK_URL_MAX })
  @IsOptional()
  @IsString()
  @MaxLength(WEBHOOK_URL_MAX)
  url?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: WEBHOOK_DESCRIPTION_MAX })
  @IsOptional()
  @IsString()
  @MaxLength(WEBHOOK_DESCRIPTION_MAX)
  description?: string | null;

  @ApiPropertyOptional({ enum: WEBHOOK_EVENTS, isArray: true, description: 'Vacío: todos' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(WEBHOOK_EVENTS.length)
  @IsString({ each: true })
  events?: string[];

  @ApiPropertyOptional({ enum: WEBHOOK_MODES, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(WEBHOOK_MODES.length)
  @IsString({ each: true })
  modes?: string[];

  @ApiPropertyOptional({
    enum: ['active', 'disabled'],
    description: 'Reactivar no vuelve a encolar nada; reenvía entregas una por una (FR-08-045)',
  })
  @IsOptional()
  @IsIn(['active', 'disabled'])
  status?: 'active' | 'disabled';
}

/** FR-08-046: one delivery in the log. */
export class WebhookDeliveryDto {
  @ApiProperty({ example: 'webhook_delivery' }) object!: 'webhook_delivery';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid', description: 'El `webhook-id`, igual en reintentos y reenvíos' })
  eventId!: string;
  @ApiProperty({ enum: EVENT_TYPES }) type!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) envelopeId!: string | null;
  @ApiProperty() livemode!: boolean;
  @ApiProperty({ enum: ['pending', 'delivered', 'failed', 'canceled'] }) status!: string;
  @ApiProperty({ example: 1 }) attempts!: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 200,
    description: 'Código HTTP de la última respuesta',
  })
  lastStatus!: number | null;
  @ApiProperty({ type: String, nullable: true }) lastError!: string | null;
  @ApiProperty({ type: Number, nullable: true, example: 184 }) lastDurationMs!: number | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) nextAttemptAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) deliveredAt!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class WebhookDeliveryListDto {
  @ApiProperty({ type: [WebhookDeliveryDto] }) data!: WebhookDeliveryDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

class WebhookEventDataDto {
  @ApiPropertyOptional({ type: EnvelopeDto, description: 'Igual que `GET /v1/envelopes/{id}`' })
  envelope?: EnvelopeDto;
  @ApiPropertyOptional({ type: RecipientDto, description: 'En los eventos `recipient.*`' })
  recipient?: RecipientDto;
  @ApiPropertyOptional({ format: 'uuid', description: 'Solo en `ping`' })
  webhookId?: string;
}

/** FR-08-043: the body SignaTrak POSTs to a subscription. Documented, never returned. */
export class WebhookEventDto {
  @ApiProperty({ format: 'uuid', description: 'Igual al encabezado `webhook-id`' }) id!: string;
  @ApiProperty({ enum: EVENT_TYPES }) type!: string;
  @ApiProperty({ format: 'date-time', description: 'Cuándo ocurrió el evento' }) createdAt!: string;
  @ApiProperty() livemode!: boolean;
  @ApiProperty({ type: WebhookEventDataDto }) data!: WebhookEventDataDto;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function webhookObject(view: WebhookView): WebhookDto {
  return {
    object: 'webhook',
    id: view.id,
    url: view.url,
    description: view.description,
    events: view.events,
    modes: view.modes,
    status: view.status,
    failingSince: iso(view.failingSince),
    lastSuccessAt: iso(view.lastSuccessAt),
    disabledAt: iso(view.disabledAt),
    previousSecretExpiresAt: iso(view.previousSecretExpiresAt),
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}

export function deliveryObject(row: WebhookDeliveryRow): WebhookDeliveryDto {
  return {
    object: 'webhook_delivery',
    id: row.id,
    eventId: row.eventId,
    type: row.type,
    envelopeId: row.envelopeId,
    livemode: row.livemode,
    status: row.status,
    attempts: row.attempts,
    lastStatus: row.lastStatus,
    lastError: row.lastError,
    lastDurationMs: row.lastDurationMs,
    nextAttemptAt: iso(row.nextAttemptAt),
    deliveredAt: iso(row.deliveredAt),
    createdAt: row.createdAt.toISOString(),
  };
}
