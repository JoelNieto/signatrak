import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { SIGNING_LINK_PROBLEMS, VERIFICATION_METHODS } from '@signatrak/shared/domain';

export class LinkSummaryDto {
  @ApiProperty({ enum: ['ready', 'unavailable'] }) state!: 'ready' | 'unavailable';

  @ApiPropertyOptional({
    enum: SIGNING_LINK_PROBLEMS,
    description: 'When unavailable: which sign.link.* message to show (FR-04-003)',
  })
  problem?: string;

  @ApiPropertyOptional({
    description: 'Values for the sign.link.* message: remitente, motivo, fecha',
    type: 'object',
    additionalProperties: { type: 'string' },
  })
  params?: Record<string, unknown>;

  @ApiPropertyOptional() senderName?: string;
  @ApiPropertyOptional() organizationName?: string;
  @ApiPropertyOptional() envelopeTitle?: string;
  @ApiPropertyOptional({ enum: VERIFICATION_METHODS }) channel?: string;

  @ApiPropertyOptional({ description: 'Masked email or phone the code goes to (FR-04-002)' })
  destination?: string;

  @ApiPropertyOptional({ description: 'An active session cookie came with the request' })
  verified?: boolean;

  @ApiPropertyOptional({ description: 'BR-04-03: seconds until verification is allowed again' })
  lockedForSeconds?: number;
}

export class CodeSentDto {
  @ApiProperty({ enum: VERIFICATION_METHODS }) channel!: string;
  @ApiProperty() destination!: string;
  @ApiProperty({ description: 'BR-04-02: when a new code can be requested' })
  resendInSeconds!: number;
}

export class VerifyCodeDto {
  @ApiProperty({ example: '123456', description: '6 digits; spaces and dashes are ignored' })
  @IsString()
  @MaxLength(20)
  code!: string;
}

export class VerifiedDto {
  @ApiProperty({ description: 'The session is in the HttpOnly cookie, never in the body' })
  verified!: true;
}

export class MemberSigningStartDto {
  @ApiProperty({ description: 'The member’s signing link token: open /firmar/{token}' })
  token!: string;

  @ApiProperty({ description: 'False when a code is still needed (SMS verification)' })
  verified!: boolean;
}
