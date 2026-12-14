import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

export class VerifyHashDto {
  @ApiProperty({
    description: 'SHA-256 of the picked PDF, hex; computed in the browser (FR-06-052)',
    example: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
  })
  @IsString()
  @Matches(/^[0-9a-fA-F]{64}$/)
  sha256!: string;
}

export class VerifiedSignerDto {
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'Masked, e.g. an•••@correo.com (BR-06-06)' }) email!: string;
}

/** FR-06-053: all a public lookup shows. */
export class VerificationResultDto {
  @ApiProperty({ example: '7K2M-9QXD-4TPA' }) verificationCode!: string;
  @ApiProperty() envelopeTitle!: string;
  @ApiProperty() organizationName!: string;
  @ApiProperty() completedAt!: Date;
  @ApiProperty() sealedAt!: Date;
  @ApiProperty({ description: "The sealed PDF's SHA-256 (FR-06-013)" }) finalHash!: string;
  @ApiProperty({ type: [String] }) documentNames!: string[];
  @ApiProperty({ type: [VerifiedSignerDto] }) signers!: VerifiedSignerDto[];
  @ApiProperty({ description: 'The audit chain verifies (FR-06-005)' }) chainIntact!: boolean;
}
