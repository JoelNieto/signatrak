import { ApiProperty } from '@nestjs/swagger';

export class TemplateDocumentDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() pageCount!: number;
}

export class RegisteredTemplateDocumentDto {
  @ApiProperty({ type: TemplateDocumentDto }) document!: TemplateDocumentDto;
  @ApiProperty({ enum: ['hasSignatures'], isArray: true }) warnings!: 'hasSignatures'[];
}
