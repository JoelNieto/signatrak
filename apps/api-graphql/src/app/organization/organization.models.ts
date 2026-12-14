import { Field, ID, InputType, Int, ObjectType } from '@nestjs/graphql';
import type { MemberRole } from '@signatrak/shared/domain';
import { MemberRoleEnum } from '../account/account.models';

/** FR-02-021, FR-02-022 */
@ObjectType('OrganizationSettings')
export class OrganizationSettingsModel {
  @Field(() => Int) defaultExpiryDays!: number;
  @Field() remindersEnabled!: boolean;
  @Field(() => Int) reminderIntervalDays!: number;
  @Field() requireTwoFactor!: boolean;
}

@ObjectType('Organization')
export class OrganizationModel {
  @Field(() => ID) id!: string;
  @Field() name!: string;
  @Field(() => OrganizationSettingsModel) settings!: OrganizationSettingsModel;
  @Field(() => String, { nullable: true }) brandColour!: string | null;
  /** FR-02-030: short-lived signed URL (BR-02-09). */
  @Field(() => String, { nullable: true }) logoUrl!: string | null;
}

/** FR-02-010 */
@ObjectType('Member')
export class MemberModel {
  @Field(() => ID) userId!: string;
  @Field() name!: string;
  @Field() email!: string;
  @Field(() => MemberRoleEnum) role!: MemberRole;
  @Field() twoFactorEnabled!: boolean;
  @Field(() => Date, { nullable: true }) lastSignInAt!: Date | null;
  @Field() joinedAt!: Date;
}

/** FR-02-004 */
@ObjectType('Invitation')
export class InvitationModel {
  @Field(() => ID) id!: string;
  @Field() email!: string;
  @Field(() => MemberRoleEnum) role!: MemberRole;
  @Field(() => String, { nullable: true }) invitedByName!: string | null;
  @Field() expiresAt!: Date;
  @Field() expired!: boolean;
  @Field(() => Int) resendCount!: number;
}

/** FR-02-001, FR-02-005: who got an invitation and who was skipped. */
@ObjectType('InviteResult')
export class InviteResultModel {
  @Field(() => [String]) invited!: string[];
  @Field(() => [String]) alreadyMember!: string[];
  @Field(() => [String]) alreadyInvited!: string[];
}

@InputType()
export class InviteMembersInput {
  @Field(() => [String]) emails!: string[];
  @Field(() => MemberRoleEnum) role!: MemberRole;
}

@InputType()
export class UpdateOrganizationSettingsInput {
  @Field(() => String, { nullable: true }) name?: string | null;
  @Field(() => Int, { nullable: true }) defaultExpiryDays?: number | null;
  @Field(() => Boolean, { nullable: true }) remindersEnabled?: boolean | null;
  @Field(() => Int, { nullable: true }) reminderIntervalDays?: number | null;
  @Field(() => Boolean, { nullable: true }) requireTwoFactor?: boolean | null;
}
