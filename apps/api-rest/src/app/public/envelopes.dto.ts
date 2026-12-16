import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  ENVELOPE_STATUSES,
  FIELD_TYPES,
  LIMITS,
  RECIPIENT_STATUSES,
  RECIPIENT_TYPES,
  VERIFICATION_METHODS,
  type PublicAuditEvent,
  type PublicEnvelope,
  type PublicEnvelopeDocument,
  type PublicEnvelopeField,
  type PublicRecipient,
} from '@signatrak/shared/domain';
import { PageQueryDto } from './templates.dto';

const METADATA_DESCRIPTION =
  'Hasta 20 pares de texto (claves de hasta 40 caracteres, valores de hasta 500) que SignaTrak guarda y devuelve en los webhooks';

/* ───────────── Requests ───────────── */

export class RoleFillDto {
  @ApiProperty({ example: 'empleado', description: 'Clave del rol en la plantilla' })
  @IsString()
  @MaxLength(60)
  role!: string;

  @ApiPropertyOptional({ example: 'María González' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ example: 'maria@example.com' })
  @IsOptional()
  @IsString()
  @MaxLength(320)
  email?: string;

  @ApiPropertyOptional({
    example: '+50760001234',
    description: 'E.164; necesario para verificación por SMS',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;
}

export class FieldValueDto {
  @ApiProperty({ example: 'salario', description: 'Clave del campo del remitente' })
  @IsString()
  @MaxLength(60)
  key!: string;

  @ApiProperty({ type: String, nullable: true, example: '1,250.00' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  value!: string | null;
}

export class CreateEnvelopeDto {
  @ApiProperty({ format: 'uuid', description: 'Plantilla compartida de la organización (D5, D6)' })
  @IsUUID()
  templateId!: string;

  @ApiProperty({
    type: [RoleFillDto],
    description: 'Una persona por rol. Un rol con persona fija puede omitirse.',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => RoleFillDto)
  recipients!: RoleFillDto[];

  @ApiPropertyOptional({
    type: [FieldValueDto],
    description: 'Valores de los campos del remitente',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => FieldValueDto)
  fields?: FieldValueDto[];

  @ApiPropertyOptional({ example: 'Contrato de María González' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ description: 'Asunto del correo; por defecto el de la plantilla' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: LIMITS.maxExpiryDays })
  @IsOptional()
  @IsInt()
  expiresInDays?: number;

  @ApiPropertyOptional({ description: 'Recordatorios automáticos' })
  @IsOptional()
  @IsBoolean()
  reminders?: boolean;

  @ApiPropertyOptional({ description: 'Días entre recordatorios' })
  @IsOptional()
  @IsInt()
  reminderIntervalDays?: number;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: METADATA_DESCRIPTION,
    example: { employeeId: 'E-1042' },
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, string>;

  @ApiPropertyOptional({
    default: false,
    description:
      'true envía el sobre en la misma llamada. Si no se puede enviar, no queda ningún borrador.',
  })
  @IsOptional()
  @IsBoolean()
  send?: boolean;

  @ApiPropertyOptional({
    description: 'El mismo correo es Firmante y Copia a propósito (BR-03-05)',
  })
  @IsOptional()
  @IsBoolean()
  confirmSignerAndCopy?: boolean;
}

export class UpdateEnvelopeDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) title?: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  subject?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsInt() expiresInDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() reminders?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() reminderIntervalDays?: number;
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: `${METADATA_DESCRIPTION}. Reemplaza el mapa completo.`,
  })
  @IsOptional()
  @IsObject()
  metadata?: Record<string, string>;
  @ApiPropertyOptional({
    type: [FieldValueDto],
    description: 'Valores de los campos del remitente',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => FieldValueDto)
  fields?: FieldValueDto[];
}

const csv = ({ value }: { value: unknown }) =>
  typeof value === 'string'
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : value;

export class EnvelopeListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    description: 'Uno o varios estados separados por coma',
    example: 'sent,viewed',
    type: String,
  })
  @IsOptional()
  @Transform(csv)
  @IsIn(ENVELOPE_STATUSES, { each: true })
  status?: string[];

  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsString() templateId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @IsOptional() @IsString() senderId?: string;
  @ApiPropertyOptional({ format: 'date-time' }) @IsOptional() @IsDateString() createdAfter?: string;
  @ApiPropertyOptional({ format: 'date-time' }) @IsOptional() @IsDateString() updatedAfter?: string;

  @ApiPropertyOptional({
    description: 'Filtra por un par de metadata: `clave:valor`',
    example: 'employeeId:E-1042',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.-]{1,40}:.{0,500}$/su)
  metadata?: string;
}

export class SendEnvelopeDto {}

export class VoidEnvelopeDto {
  @ApiProperty({ example: 'Se envió con el salario equivocado' })
  @IsString()
  @MaxLength(LIMITS.voidReasonMaxLength)
  reason!: string;
}

export class ExtendEnvelopeDto {
  @ApiProperty({
    example: '2027-01-31',
    description: 'Nueva fecha de vencimiento (AAAA-MM-DD, hora de Panamá), hasta 120 días',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/u)
  expiresOn!: string;
}

export class CorrectRecipientDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(320) email?: string;
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string | null;
}

export class DownloadQueryDto {
  @ApiPropertyOptional({ enum: ['documents', 'certificate', 'all'] })
  @IsOptional()
  @IsIn(['documents', 'certificate', 'all'])
  part?: 'documents' | 'certificate' | 'all';
}

/* ───────────── Responses ───────────── */

export class EnvelopeDocumentDto implements PublicEnvelopeDocument {
  @ApiProperty({ example: 'document' }) object!: 'document';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() order!: number;
  @ApiProperty({ type: Number, nullable: true }) pageCount!: number | null;
  @ApiProperty({ type: String, nullable: true, description: 'SHA-256 al enviar' })
  sha256AtSend!: string | null;
}

export class RecipientDto implements PublicRecipient {
  @ApiProperty({ example: 'recipient' }) object!: 'recipient';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ type: String, nullable: true, example: 'empleado', description: 'Clave del rol' })
  role!: string | null;
  @ApiProperty({ enum: RECIPIENT_TYPES }) type!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty() routingOrder!: number;
  @ApiProperty({ enum: VERIFICATION_METHODS }) verificationMethod!: string;
  @ApiProperty({ enum: RECIPIENT_STATUSES }) status!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) sentAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) viewedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) signedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) declinedAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) declineReason!: string | null;
}

export class EnvelopeFieldDto implements PublicEnvelopeField {
  @ApiProperty({ example: 'salario' }) key!: string;
  @ApiProperty({ enum: FIELD_TYPES }) type!: string;
  @ApiProperty({ type: String, nullable: true }) label!: string | null;
  @ApiProperty({ type: String, nullable: true }) value!: string | null;
}

export class EnvelopeSenderDto {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() name!: string;
}

export class EnvelopeSettingsDto {
  @ApiProperty() expiresInDays!: number;
  @ApiProperty() reminders!: boolean;
  @ApiProperty() reminderIntervalDays!: number;
  @ApiProperty() routingEnabled!: boolean;
}

export class EnvelopeDto implements PublicEnvelope {
  @ApiProperty({ example: 'envelope' }) object!: 'envelope';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() livemode!: boolean;
  @ApiProperty({ enum: ENVELOPE_STATUSES }) status!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ type: String, nullable: true }) subject!: string | null;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) templateId!: string | null;
  @ApiProperty({ type: EnvelopeSenderDto }) sender!: EnvelopeSenderDto;
  @ApiProperty({ type: EnvelopeSettingsDto }) settings!: EnvelopeSettingsDto;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  metadata!: Record<string, string>;
  @ApiProperty({ type: [EnvelopeDocumentDto] }) documents!: EnvelopeDocumentDto[];
  @ApiProperty({ type: [RecipientDto] }) recipients!: RecipientDto[];
  @ApiProperty({ type: [EnvelopeFieldDto], description: 'Campos del remitente con su valor' })
  fields!: EnvelopeFieldDto[];
  @ApiProperty({ type: String, nullable: true }) voidReason!: string | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) sentAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) expiresAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) completedAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) voidedAt!: string | null;
}

export class EnvelopeListDto {
  @ApiProperty({ type: [EnvelopeDto] }) data!: EnvelopeDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

export class AuditActorDto {
  @ApiProperty({ example: 'signer', description: 'member, signer, api o system' }) kind!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Id del miembro, del destinatario o de la clave de API, según `kind`',
  })
  id!: string | null;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
}

export class AuditEventDto implements PublicAuditEvent {
  @ApiProperty({ example: 'audit_event' }) object!: 'audit_event';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 1, description: 'Orden dentro del sobre, desde 1' }) sequence!: number;
  @ApiProperty({ example: 'envelope.sent' }) type!: string;
  @ApiProperty({ type: AuditActorDto }) actor!: AuditActorDto;
  @ApiProperty({ type: String, nullable: true }) ip!: string | null;
  @ApiProperty({ type: String, nullable: true }) userAgent!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) payload!: Record<string, unknown>;
  @ApiProperty({ description: 'SHA-256 del evento encadenado (FRD-06)' }) hash!: string;
  @ApiProperty({ format: 'date-time' }) occurredAt!: string;
}

export class AuditTrailDto {
  @ApiProperty({ type: [AuditEventDto] }) data!: AuditEventDto[];
}

export class RemindResultDto {
  @ApiProperty({ type: [RecipientDto], description: 'Firmantes a quienes se les recordó' })
  data!: RecipientDto[];
}
