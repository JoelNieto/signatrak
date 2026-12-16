import { Field, ID, ObjectType, registerEnumType } from '@nestjs/graphql';
import { IN_APP_NOTIFICATION_KINDS, type InAppNotificationKind } from '@signatrak/shared/domain';

export const InAppNotificationKindEnum = Object.fromEntries(
  IN_APP_NOTIFICATION_KINDS.map((k) => [k, k]),
) as Record<InAppNotificationKind, InAppNotificationKind>;
registerEnumType(InAppNotificationKindEnum, { name: 'InAppNotificationKind' });

/** FR-07-050: one item in the member's bell, linking to its envelope. */
@ObjectType('InAppNotification')
export class InAppNotificationModel {
  @Field(() => ID) id!: string;
  @Field(() => InAppNotificationKindEnum) kind!: InAppNotificationKind;
  @Field(() => ID, { nullable: true }) envelopeId!: string | null;
  @Field() envelopeTitle!: string;
  @Field(() => String, { nullable: true }) signerName!: string | null;
  @Field(() => String, { nullable: true }) recipientEmail!: string | null;
  @Field(() => Date, { nullable: true }) expiresAt!: Date | null;
  /** FR-08-006, FR-08-045: the webhook URL or API key name of an integration notice. */
  @Field(() => String, { nullable: true }) subject!: string | null;
  @Field(() => Date, { nullable: true }) readAt!: Date | null;
  @Field() createdAt!: Date;
}
