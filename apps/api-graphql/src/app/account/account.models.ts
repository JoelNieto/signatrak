import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
import { MEMBER_ROLES, type MemberRole } from '@signatrak/shared/domain';

export const MemberRoleEnum = Object.fromEntries(MEMBER_ROLES.map((r) => [r, r])) as Record<
  MemberRole,
  MemberRole
>;
registerEnumType(MemberRoleEnum, { name: 'MemberRole' });

@ObjectType('MyOrganization')
export class MyOrganizationModel {
  @Field(() => ID) id!: string;
  @Field() name!: string;
  @Field(() => MemberRoleEnum) role!: MemberRole;
}

/** FRD-01: the signed-in member, for the shell, header and organization switcher. */
@ObjectType('Me')
export class MeModel {
  @Field(() => ID) id!: string;
  @Field() name!: string;
  @Field() email!: string;
  @Field() emailVerified!: boolean;
  @Field() twoFactorEnabled!: boolean;
  @Field(() => [MyOrganizationModel]) organizations!: MyOrganizationModel[];
  @Field(() => ID) activeOrganizationId!: string;
  /** FR-02-022: the active organization requires two-step verification. */
  @Field() twoFactorRequired!: boolean;
}

/** FRD-01 "Events and audit": one of the member's own account events. */
@ObjectType('SecurityEvent')
export class SecurityEventModel {
  @Field(() => ID) id!: string;
  /** e.g. session.signed_in, password.changed (FRD-01 events table). */
  @Field() type!: string;
  @Field(() => String, { nullable: true }) ip!: string | null;
  @Field(() => String, { nullable: true }) userAgent!: string | null;
  @Field() occurredAt!: Date;
}

@InputType()
export class UpdateProfileInput {
  @Field() name!: string;
}
