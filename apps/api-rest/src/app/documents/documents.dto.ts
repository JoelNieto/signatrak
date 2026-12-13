import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { LIMITS } from '@signatrak/shared/domain';

export class RegisterDocumentDto {
  @ApiProperty({ description: 'From POST /v1/uploads, after the file was PUT to its URL' })
  @IsUUID()
  uploadId!: string;

  @ApiProperty({ example: 'Contrato de arrendamiento.pdf' })
  @IsString()
  @MinLength(1)
  @MaxLength(LIMITS.maxDocumentNameLength)
  name!: string;
}

export class PageSizeDto {
  @ApiProperty({ description: 'PDF points' }) width!: number;
  @ApiProperty({ description: 'PDF points' }) height!: number;
}

export class DocumentDto {
  @ApiProperty() id!: string;
  @ApiProperty() envelopeId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() order!: number;
  @ApiProperty() pageCount!: number;
  @ApiProperty({ type: [PageSizeDto] }) pages!: PageSizeDto[];
  @ApiProperty({ description: 'SHA-256 of the file as uploaded' }) originalHash!: string;
  @ApiProperty({ description: 'SHA-256 of the stored file (forms flattened)' })
  contentHash!: string;
  @ApiProperty() hasExistingSignatures!: boolean;
}

export class RegisteredDocumentDto {
  @ApiProperty({ type: DocumentDto }) document!: DocumentDto;

  @ApiProperty({
    enum: ['hasSignatures'],
    isArray: true,
    description: 'Non-blocking notices (FR-03-004); i18n keys under upload.*',
  })
  warnings!: 'hasSignatures'[];
}
