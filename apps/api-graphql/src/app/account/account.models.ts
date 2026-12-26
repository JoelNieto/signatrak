import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  MEMBER_ROLES,
  SIGNATURE_KINDS,
  SIGNATURE_METHODS,
  type MemberRole,
  type SignatureKind,
  type SignatureMethod,
} from '@signatrak/shared/domain';

export const MemberRoleEnum = Object.fromEntries(MEMBER_ROLES.map((r) => [r, r])) as Record<
  MemberRole,
  MemberRole
>;
registerEnumType(MemberRoleEnum, { name: 'MemberRole' });

export const SignatureKindEnum = Object.fromEntries(SIGNATURE_KINDS.map((k) => [k, k])) as Record<
  SignatureKind,
  SignatureKind
>;
registerEnumType(SignatureKindEnum, { name: 'SignatureKind' });

const SignatureMethodEnum = Object.fromEntries(SIGNATURE_METHODS.map((m) => [m, m])) as Record<
  SignatureMethod,
  SignatureMethod
>;
registerEnumType(SignatureMethodEnum, { name: 'SignatureMethod' });

@ObjectType('MyOrganization')
export class MyOrganizationModel {
  @Field(() => ID) id!: string;
  @Field() name!: string;
  @Field(() => MemberRoleEnum) role!: MemberRole;
}

/** FR-07-052: member emails that can be turned off; all on by default. */
@ObjectType('NotificationPreferences')
export class NotificationPreferencesModel {
  @Field() recipientSigned!: boolean;
  @Field() envelopeCompleted!: boolean;
  @Field() expiringSoon!: boolean;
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
  /** FR-07-052 */
  @Field(() => NotificationPreferencesModel) notificationPreferences!: NotificationPreferencesModel;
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

/** FR-01-051: one image saved in the profile. */
@ObjectType('SavedSignature')
export class SavedSignatureModel {
  @Field(() => SignatureMethodEnum) method!: SignatureMethod;
  /** Short-lived URL of the PNG (XR-06). */
  @Field() imageUrl!: string;
}

/** FR-01-051: at most one signature and one set of initials. */
@ObjectType('SavedSignatures')
export class SavedSignaturesModel {
  @Field(() => SavedSignatureModel, { nullable: true }) signature!: SavedSignatureModel | null;
  @Field(() => SavedSignatureModel, { nullable: true }) initials!: SavedSignatureModel | null;
}

@InputType()
export class SaveSignatureInput {
  @Field(() => SignatureKindEnum) kind!: SignatureKind;
  @Field(() => SignatureMethodEnum) method!: SignatureMethod;
  @Field({ description: 'PNG or JPG, base64, at most 2 MB decoded (BR-04-08)' }) image!: string;
  @Field(() => String, { nullable: true, description: 'Typed signatures' }) font?: string | null;
  @Field(() => String, { nullable: true, description: 'Typed signatures: the text as typed' })
  typedText?: string | null;
}

@InputType()
export class UpdateProfileInput {
  @Field() name!: string;
}

/** FR-07-052: only the fields given change. */
@InputType()
export class NotificationPreferencesInput {
  @Field(() => Boolean, { nullable: true }) recipientSigned?: boolean;
  @Field(() => Boolean, { nullable: true }) envelopeCompleted?: boolean;
  @Field(() => Boolean, { nullable: true }) expiringSoon?: boolean;
}
