import { Field, ID, ObjectType, registerEnumType } from '@nestjs/graphql';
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
}
