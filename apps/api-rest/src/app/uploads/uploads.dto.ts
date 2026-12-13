import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, Max, MaxLength, Min } from 'class-validator';
import { LIMITS } from '@signatrak/shared/domain';

export class CreateUploadDto {
  @ApiProperty({ example: 'Contrato de arrendamiento.pdf' })
  @IsString()
  @MaxLength(255)
  fileName!: string;

  @ApiProperty({ enum: ['application/pdf'] })
  @IsIn(['application/pdf'])
  contentType!: 'application/pdf';

  @ApiProperty({ description: 'File size in bytes', maximum: LIMITS.maxPdfBytes })
  @IsInt()
  @Min(1)
  @Max(LIMITS.maxPdfBytes)
  sizeBytes!: number;
}

export class UploadTicketDto {
  @ApiProperty({ description: 'Pass to POST /v1/envelopes/{id}/documents once the PUT succeeds' })
  uploadId!: string;

  @ApiProperty({ description: 'Presigned URL: PUT the file bytes here with the same Content-Type' })
  url!: string;

  @ApiProperty({ example: 'PUT' })
  method!: 'PUT';

  @ApiProperty({ description: 'Seconds until the URL expires' })
  expiresIn!: number;
}
