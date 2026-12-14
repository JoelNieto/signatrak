import { ApiProperty } from '@nestjs/swagger';
import { IsBase64, MaxLength } from 'class-validator';

/** FR-02-030: base64 of a PNG or JPEG up to 1 MB. */
export class UploadLogoDto {
  @ApiProperty({ description: 'Base64 of a PNG or JPEG, up to 1 MB, at least 200 px wide' })
  @IsBase64()
  @MaxLength(1_400_000)
  image!: string;
}

/** FR-02-030: the stored logo, as a short-lived signed URL (BR-02-09). */
export class LogoDto {
  @ApiProperty({ type: String, nullable: true }) logoUrl!: string | null;
}
