import { Field, Float, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  ENVELOPE_STATUSES,
  FIELD_TYPES,
  RECIPIENT_STATUSES,
  RECIPIENT_TYPES,
  VERIFICATION_METHODS,
  type EnvelopeStatus,
  type FieldType,
  type RecipientStatus,
  type RecipientType,
  type VerificationMethod,
} from '@signatrak/shared/domain';
import { QUICK_FILTERS, type QuickFilter } from '@signatrak/server/envelopes';

/*
 * Thin GraphQL types over the Drizzle rows (tech-stack guardrail: keep @ObjectType
 * classes thin). Field names match the Drizzle row properties so rows can be
 * returned as-is. Enum values are the domain's string values.
 */

const asEnum = <T extends string>(values: readonly T[]) =>
  Object.fromEntries(values.map((v) => [v, v])) as Record<T, T>;

export const EnvelopeStatusEnum = asEnum(ENVELOPE_STATUSES);
export const RecipientStatusEnum = asEnum(RECIPIENT_STATUSES);
export const RecipientTypeEnum = asEnum(RECIPIENT_TYPES);
export const VerificationMethodEnum = asEnum(VERIFICATION_METHODS);
export const FieldTypeEnum = asEnum(FIELD_TYPES);
export const QuickFilterEnum = asEnum(QUICK_FILTERS);

registerEnumType(EnvelopeStatusEnum, { name: 'EnvelopeStatus' });
registerEnumType(RecipientStatusEnum, { name: 'RecipientStatus' });
registerEnumType(RecipientTypeEnum, { name: 'RecipientType' });
registerEnumType(VerificationMethodEnum, { name: 'VerificationMethod' });
registerEnumType(FieldTypeEnum, { name: 'FieldType' });
registerEnumType(QuickFilterEnum, { name: 'EnvelopeQuickFilter' });

@ObjectType('PageSize')
export class PageSizeModel {
  @Field(() => Float) width!: number;
  @Field(() => Float) height!: number;
}

@ObjectType('Document')
export class DocumentModel {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  @Field(() => Int) order!: number;
  @Field(() => Int, { nullable: true }) pageCount!: number | null;
  @Field(() => [PageSizeModel], { nullable: true }) pages!: PageSizeModel[] | null;
  @Field(() => String, { nullable: true }) originalHash!: string | null;
  @Field(() => Boolean) hasExistingSignatures!: boolean;
}

@ObjectType('Recipient')
export class RecipientModel {
  @Field(() => ID) id!: string;
  @Field(() => RecipientTypeEnum) type!: RecipientType;
  @Field(() => String) name!: string;
  @Field(() => String) email!: string;
  @Field(() => String, { nullable: true }) phone!: string | null;
  @Field(() => Int) routingOrder!: number;
  @Field(() => VerificationMethodEnum) verificationMethod!: VerificationMethod;
  @Field(() => RecipientStatusEnum) status!: RecipientStatus;
  @Field(() => String, { nullable: true }) colour!: string | null;
  @Field(() => Date, { nullable: true }) sentAt!: Date | null;
  @Field(() => Date, { nullable: true }) viewedAt!: Date | null;
  @Field(() => Date, { nullable: true }) signedAt!: Date | null;
  @Field(() => Date, { nullable: true }) declinedAt!: Date | null;
}

@ObjectType('Field')
export class FieldModel {
  @Field(() => ID) id!: string;
  @Field(() => ID) documentId!: string;
  @Field(() => ID) recipientId!: string;
  @Field(() => FieldTypeEnum) type!: FieldType;
  @Field(() => Int) page!: number;
  @Field(() => Float, { description: 'PDF points from the page origin' }) x!: number;
  @Field(() => Float) y!: number;
  @Field(() => Float) width!: number;
  @Field(() => Float) height!: number;
  @Field(() => Boolean) required!: boolean;
  @Field(() => String, { nullable: true }) label!: string | null;
  @Field(() => String, { nullable: true }) placeholder!: string | null;
  @Field(() => Int, { nullable: true }) maxLength!: number | null;
}

@ObjectType('Envelope')
export class EnvelopeModel {
  @Field(() => ID) id!: string;
  @Field(() => String) title!: string;
  @Field(() => String, { nullable: true }) subject!: string | null;
  @Field(() => String, { nullable: true }) message!: string | null;
  @Field(() => EnvelopeStatusEnum) status!: EnvelopeStatus;
  @Field(() => ID) senderId!: string;
  @Field(() => Boolean) routingEnabled!: boolean;
  @Field(() => Int) expiryDays!: number;
  @Field(() => Date, { nullable: true }) expiresAt!: Date | null;
  @Field(() => Boolean) reminderEnabled!: boolean;
  @Field(() => Int) reminderIntervalDays!: number;
  @Field(() => Date, { nullable: true }) sentAt!: Date | null;
  @Field(() => Date, { nullable: true }) completedAt!: Date | null;
  @Field(() => Date, { nullable: true }) voidedAt!: Date | null;
  @Field(() => String, { nullable: true }) voidReason!: string | null;
  @Field(() => Date) lastActivityAt!: Date;
  @Field(() => Date) createdAt!: Date;
  @Field(() => Date) updatedAt!: Date;
  // documents, recipients and fields are resolved by EnvelopesResolver via DataLoader.
}

@ObjectType('EnvelopePage')
export class EnvelopePageModel {
  @Field(() => [EnvelopeModel], { complexity: 50 }) items!: EnvelopeModel[];
  @Field(() => Int) total!: number;
  @Field(() => Int) page!: number;
  @Field(() => Int) pageSize!: number;
}

@InputType()
export class EnvelopeFilterInput {
  @Field(() => QuickFilterEnum, { nullable: true }) quick?: QuickFilter;
  @Field(() => String, { nullable: true }) search?: string;
  @Field(() => [EnvelopeStatusEnum], { nullable: true }) statuses?: EnvelopeStatus[];
  @Field(() => ID, { nullable: true, description: 'Admins only (FR-03-062)' }) senderId?: string;
  @Field(() => Date, { nullable: true }) from?: Date;
  @Field(() => Date, { nullable: true }) to?: Date;
}

@InputType()
export class CreateEnvelopeInput {
  @Field(() => String) title!: string;
}
