import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import {
  FIELD_TYPES,
  RECIPIENT_TYPES,
  VERIFICATION_METHODS,
  type PublicTemplate,
  type PublicTemplateSummary,
} from '@signatrak/shared/domain';

/** FR-08-061: `limit` and `cursor`, shared by every list. */
export class PageQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ description: 'El `nextCursor` de la página anterior' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}

export class TemplateListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Parte del nombre de la plantilla', example: 'Contrato' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;
}

export class TemplateDocumentDto {
  @ApiProperty({ example: 'document' }) object!: 'document';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'Contrato de trabajo' }) name!: string;
  @ApiProperty({ example: 1 }) order!: number;
  @ApiProperty({ type: Number, nullable: true, example: 3 }) pageCount!: number | null;
}

export class FixedPersonDto {
  @ApiProperty({ example: 'Recursos Humanos' }) name!: string;
  @ApiProperty({ example: 'rrhh@empresa.com.pa' }) email!: string;
  @ApiProperty({ type: String, nullable: true, example: '+50760001234' }) phone!: string | null;
}

export class TemplateRoleDto {
  @ApiProperty({
    example: 'empleado',
    description: 'Clave estable del rol; se usa en `recipients[].role` al crear un sobre',
  })
  key!: string;
  @ApiProperty({ example: 'Empleado' }) name!: string;
  @ApiProperty({ enum: RECIPIENT_TYPES }) type!: string;
  @ApiProperty({ example: 1 }) routingOrder!: number;
  @ApiProperty({ enum: VERIFICATION_METHODS }) verificationMethod!: string;
  @ApiProperty({
    type: FixedPersonDto,
    nullable: true,
    description: 'Persona fija del rol (FR-05-011); si viene, no hace falta enviarla',
  })
  fixedPerson!: FixedPersonDto | null;
}

export class TemplateFieldDto {
  @ApiProperty({
    example: 'salario',
    description: 'Clave del campo del remitente; se usa en `fields[].key`',
  })
  key!: string;
  @ApiProperty({ enum: FIELD_TYPES }) type!: string;
  @ApiProperty({ type: String, nullable: true, example: 'Salario mensual' }) label!: string | null;
  @ApiProperty() required!: boolean;
  @ApiProperty({ type: [String], nullable: true, description: 'Opciones de una Lista' })
  options!: string[] | null;
  @ApiProperty({ type: String, nullable: true }) defaultValue!: string | null;
}

export class TemplateSettingsDto {
  @ApiProperty({ type: String, nullable: true }) subject!: string | null;
  @ApiProperty({ type: String, nullable: true }) message!: string | null;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'null: el valor por defecto de la organización al usarla',
  })
  expiryDays!: number | null;
  @ApiProperty({ type: Boolean, nullable: true }) reminderEnabled!: boolean | null;
  @ApiProperty({ type: Number, nullable: true }) reminderIntervalDays!: number | null;
  @ApiProperty() routingEnabled!: boolean;
}

export class TemplateRoleSummaryDto {
  @ApiProperty({ example: 'empleado' }) key!: string;
  @ApiProperty({ example: 'Empleado' }) name!: string;
  @ApiProperty({ enum: RECIPIENT_TYPES }) type!: string;
}

export class TemplateSummaryDto implements PublicTemplateSummary {
  @ApiProperty({ example: 'template' }) object!: 'template';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ description: 'Igual que el modo de la clave; las plantillas sirven a ambos' })
  livemode!: boolean;
  @ApiProperty({ example: 'Contrato de trabajo' }) name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ description: 'false si le falta un documento o un rol firmante (FR-05-004)' })
  usable!: boolean;
  @ApiProperty({ example: 1 }) documentCount!: number;
  @ApiProperty({ type: [TemplateRoleSummaryDto] }) roles!: TemplateRoleSummaryDto[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}

export class TemplateListDto {
  @ApiProperty({ type: [TemplateSummaryDto] }) data!: TemplateSummaryDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}

export class TemplateDto implements PublicTemplate {
  @ApiProperty({ example: 'template' }) object!: 'template';
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() livemode!: boolean;
  @ApiProperty({ example: 'Contrato de trabajo' }) name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty() usable!: boolean;
  @ApiProperty({ type: TemplateSettingsDto }) settings!: TemplateSettingsDto;
  @ApiProperty({ type: [TemplateDocumentDto] }) documents!: TemplateDocumentDto[];
  @ApiProperty({ type: [TemplateRoleDto] }) roles!: TemplateRoleDto[];
  @ApiProperty({ type: [TemplateFieldDto], description: 'Campos que llena el remitente' })
  fields!: TemplateFieldDto[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
}
