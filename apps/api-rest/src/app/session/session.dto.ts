import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { MEMBER_ROLES, type MemberRole } from '@signatrak/shared/domain';

export class SwitchOrganizationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  organizationId!: string;
}

/** FR-01-041: the organization the session now acts in. */
export class ActiveOrganizationDto {
  @ApiProperty({ format: 'uuid' }) organizationId!: string;
  @ApiProperty({ enum: MEMBER_ROLES }) role!: MemberRole;
}
