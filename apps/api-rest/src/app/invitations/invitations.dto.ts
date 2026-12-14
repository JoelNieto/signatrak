import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/** FR-02-002: only the organization's name and the invited address. */
export class InvitationPreviewDto {
  @ApiProperty() organizationName!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ description: 'Whether to ask for sign-in or for a new account' })
  accountExists!: boolean;
}

/** FR-02-002: empty when signed in; name and password to create the account. */
export class AcceptInvitationDto {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;
}

/** FR-02-003: the organization that is now active. */
export class AcceptedInvitationDto {
  @ApiProperty({ format: 'uuid' }) organizationId!: string;
}
