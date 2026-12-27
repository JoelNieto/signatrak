import { Field, Float, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  FIELD_ALIGNS,
  FIELD_COLOURS,
  FIELD_FONTS,
  ENVELOPE_STATUSES,
  FIELD_TYPES,
  RECIPIENT_DELIVERY_STATUSES,
  RECIPIENT_STATUSES,
  RECIPIENT_TYPES,
  SENDER_FIELD_TYPES,
  VERIFICATION_METHODS,
  type EnvelopeStatus,
  type FieldType,
  type RecipientStatus,
  type RecipientType,
  type SenderFieldType,
  type VerificationMethod,
  type FieldAlign,
  type FieldColour,
  type FieldFont,
} from '@signatrak/shared/domain';
import { QUICK_FILTERS, SEALED_PARTS, type QuickFilter } from '@signatrak/server/envelopes';
import { SENDER_ACTIONS } from '@signatrak/shared/domain';

/*
 * Thin GraphQL types over the Drizzle rows (tech-stack guardrail: keep @ObjectType
 * classes thin). Field names match the Drizzle row properties so rows can be
 * returned as-is. Enum values are the domain's string values.
 */

const asEnum = <T extends string>(values: readonly T[]) =>
  Object.fromEntries(values.map((v) => [v, v])) as Record<T, T>;

export const EnvelopeStatusEnum = asEnum(ENVELOPE_STATUSES);
export const RecipientStatusEnum = asEnum(RECIPIENT_STATUSES);
export const RecipientDeliveryStatusEnum = asEnum(RECIPIENT_DELIVERY_STATUSES);
export const RecipientTypeEnum = asEnum(RECIPIENT_TYPES);
export const VerificationMethodEnum = asEnum(VERIFICATION_METHODS);
export const FieldTypeEnum = asEnum(FIELD_TYPES);
export const SenderFieldTypeEnum = asEnum(SENDER_FIELD_TYPES);
export const FieldColourEnum = asEnum(FIELD_COLOURS);
export const FieldFontEnum = asEnum(FIELD_FONTS);
export const FieldAlignEnum = asEnum(FIELD_ALIGNS);
export const QuickFilterEnum = asEnum(QUICK_FILTERS);
export const SenderActionEnum = asEnum(SENDER_ACTIONS);
export const SealingStatusEnum = asEnum(['notApplicable', 'sealing', 'sealed', 'failed'] as const);
export const SealedPartEnum = asEnum(SEALED_PARTS);

registerEnumType(EnvelopeStatusEnum, { name: 'EnvelopeStatus' });
registerEnumType(RecipientStatusEnum, { name: 'RecipientStatus' });
registerEnumType(RecipientDeliveryStatusEnum, {
  name: 'RecipientDeliveryStatus',
  description: "FR-07-022: the latest signing request or reminder email's delivery",
});
registerEnumType(RecipientTypeEnum, { name: 'RecipientType' });
registerEnumType(VerificationMethodEnum, { name: 'VerificationMethod' });
registerEnumType(FieldTypeEnum, { name: 'FieldType' });
registerEnumType(SenderFieldTypeEnum, {
  name: 'SenderFieldType',
  description: 'FR-05-050: Texto, Fecha, Número or Lista',
});
registerEnumType(FieldColourEnum, { name: 'FieldColour', description: 'BR-09-01' });
registerEnumType(FieldFontEnum, { name: 'FieldFont' });
registerEnumType(FieldAlignEnum, { name: 'FieldAlign' });
registerEnumType(QuickFilterEnum, { name: 'EnvelopeQuickFilter' });
registerEnumType(SenderActionEnum, { name: 'SenderAction' });
registerEnumType(SealingStatusEnum, { name: 'SealingStatus' });
registerEnumType(SealedPartEnum, { name: 'SealedPart' });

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
  @Field(() => String, { nullable: true, description: 'SHA-256 of the file as uploaded' })
  originalHash!: string | null;
  @Field(() => String, { nullable: true, description: 'SHA-256 of the stored file' })
  contentHash!: string | null;
  @Field(() => String, { nullable: true, description: 'SHA-256 recorded at send (FR-03-041)' })
  hashAtSend!: string | null;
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
  @Field(() => String, { nullable: true }) declineReason!: string | null;
  @Field(() => Date, { nullable: true }) lastReminderAt!: Date | null;
}

/** FRD-09 */
@ObjectType('FieldStyle')
export class FieldStyleModel {
  @Field(() => FieldColourEnum) colour!: FieldColour;
  @Field(() => Boolean) bold!: boolean;
  @Field(() => Boolean) italic!: boolean;
  @Field(() => Int, { nullable: true, description: 'Points; null: Automático' }) size!:
    number | null;
  @Field(() => FieldAlignEnum) align!: FieldAlign;
  @Field(() => FieldFontEnum) font!: FieldFont;
}

@InputType()
export class FieldStyleInput {
  @Field(() => FieldColourEnum) colour!: FieldColour;
  @Field(() => Boolean) bold!: boolean;
  @Field(() => Boolean) italic!: boolean;
  @Field(() => Int, { nullable: true, description: 'Points; null: Automático' }) size!:
    number | null;
  @Field(() => FieldAlignEnum) align!: FieldAlign;
  @Field(() => FieldFontEnum) font!: FieldFont;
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
  @Field(() => FieldStyleModel, { nullable: true, description: 'Null: the default style' })
  style!: FieldStyleModel | null;
  @Field(() => [String], { nullable: true, description: 'Lista: the options (FR-03-023)' })
  options!: string[] | null;
}

@ObjectType('SenderField', {
  description:
    'FR-05-050..052: a value the sender fills before sending. Placements with the same key share the value and settings.',
})
export class SenderFieldModel {
  @Field(() => ID) id!: string;
  @Field(() => ID) documentId!: string;
  @Field(() => String, { description: 'FR-05-052: stable across label renames' }) key!: string;
  @Field(() => SenderFieldTypeEnum) type!: SenderFieldType;
  @Field(() => Int) page!: number;
  @Field(() => Float) x!: number;
  @Field(() => Float) y!: number;
  @Field(() => Float) width!: number;
  @Field(() => Float) height!: number;
  @Field(() => Boolean) required!: boolean;
  @Field(() => String) label!: string;
  @Field(() => String, { nullable: true }) placeholder!: string | null;
  @Field(() => Int, { nullable: true }) maxLength!: number | null;
  @Field(() => FieldStyleModel, { nullable: true, description: 'Null: the default style' })
  style!: FieldStyleModel | null;
  @Field(() => Boolean) multiline!: boolean;
  @Field(() => Float, { nullable: true }) minValue!: number | null;
  @Field(() => Float, { nullable: true }) maxValue!: number | null;
  @Field(() => Int, { nullable: true }) decimals!: number | null;
  @Field(() => [String], { nullable: true }) options!: string[] | null;
  @Field(() => String, { nullable: true }) defaultValue!: string | null;
  @Field(() => String, {
    nullable: true,
    description:
      "Canonical form: Número with '.' and its decimals, Fecha as YYYY-MM-DD. Always null on a template.",
  })
  value!: string | null;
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
  @Field(() => ID, { nullable: true, description: 'FR-05-031; null once the template is deleted' })
  sourceTemplateId!: string | null;
  @Field(() => String, { nullable: true, description: 'FR-05-043: kept after deletion' })
  sourceTemplateName!: string | null;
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

@ObjectType('EnvelopeCounts', {
  description: 'Envelopes in each sidebar view; same rules as the quick filters (FR-03-061)',
})
export class EnvelopeCountsModel {
  @Field(() => Int) all!: number;
  @Field(() => Int) needsMySignature!: number;
  @Field(() => Int) waitingForOthers!: number;
  @Field(() => Int) completed!: number;
  @Field(() => Int) drafts!: number;
  @Field(() => Int) expiredOrDeclined!: number;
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

@ObjectType('SendIssue', {
  description: 'Something that blocks sending (FR-03-040); code maps to send.<code>',
})
export class SendIssueModel {
  @Field(() => String) code!: string;
  @Field(() => ID, { nullable: true }) recipientId?: string;
  @Field(() => String, { nullable: true }) nombre?: string;
  @Field(() => String, { nullable: true }) email?: string;
  @Field(() => Int, { nullable: true }) min?: number;
  @Field(() => Int, { nullable: true }) max?: number;
  @Field(() => String, { nullable: true, description: 'Issues about a sender field: its key' })
  key?: string;
  @Field(() => String, { nullable: true, description: 'Issues about a field: its label' })
  campo?: string;
  @Field(() => String, {
    nullable: true,
    description: 'Issues about text that cannot print: the characters',
  })
  caracteres?: string;
}

@ObjectType('AuditEvent', { description: 'One entry of the envelope audit trail (XR-05)' })
export class AuditEventModel {
  @Field(() => ID) id!: string;
  @Field(() => String) type!: string;
  @Field(() => Date) occurredAt!: Date;
  @Field(() => String, { description: 'member, signer, api or system' }) actorKind!: string;
  @Field(() => ID, { nullable: true, description: 'The recipient the event is about, if any' })
  recipientId!: string | null;
  @Field(() => String, { nullable: true, description: 'Who acted, when a person did (FR-06-004)' })
  actorName!: string | null;
  @Field(() => String, { nullable: true }) ip!: string | null;
  @Field(() => String, { nullable: true, description: 'Browser or device of the actor' })
  userAgent!: string | null;
  @Field(() => String, { description: 'Event details as JSON' }) payloadJson!: string;
  @Field(() => String) hash!: string;
}

@ObjectType('Sealing', { description: 'FR-06-042: where sealing stands' })
export class SealingModel {
  @Field(() => SealingStatusEnum) status!: keyof typeof SealingStatusEnum;
  @Field(() => Date, { nullable: true }) sealedAt!: Date | null;
  @Field(() => String, { nullable: true, description: 'BR-06-04, as XXXX-XXXX-XXXX' })
  verificationCode!: string | null;
}

@ObjectType('SendResult')
export class SendResultModel {
  @Field(() => EnvelopeModel) envelope!: EnvelopeModel;
  @Field(() => Int, { description: 'Recipients notified by this call; 0 on a replay (FR-03-042)' })
  notified!: number;
}

@ObjectType('RecipientSuggestion')
export class RecipientSuggestionModel {
  @Field(() => String) name!: string;
  @Field(() => String) email!: string;
}

@ObjectType('EnvelopeListChange')
export class EnvelopeListChangeModel {
  @Field(() => ID) envelopeId!: string;
}

@InputType()
export class CreateEnvelopeInput {
  @Field(() => String, { nullable: true, description: 'Blank: named after the first document' })
  title?: string;
}

@InputType()
export class UpdateEnvelopeInput {
  @Field(() => String, { nullable: true }) title?: string;
  @Field(() => String, { nullable: true }) subject?: string | null;
  @Field(() => String, { nullable: true }) message?: string | null;
  @Field(() => Int, { nullable: true }) expiryDays?: number;
  @Field(() => Boolean, { nullable: true }) reminderEnabled?: boolean;
  @Field(() => Int, { nullable: true }) reminderIntervalDays?: number;
}

@InputType()
export class RecipientInput {
  @Field(() => RecipientTypeEnum) type!: RecipientType;
  @Field(() => String) name!: string;
  @Field(() => String) email!: string;
  @Field(() => String, { nullable: true }) phone?: string | null;
  @Field(() => Int, { nullable: true }) routingOrder?: number;
  @Field(() => VerificationMethodEnum, { nullable: true }) verificationMethod?: VerificationMethod;
  @Field(() => Boolean, { nullable: true, description: 'BR-03-05' }) confirmSignerAndCopy?: boolean;
}

@InputType()
export class RecipientPatchInput {
  @Field(() => RecipientTypeEnum, { nullable: true }) type?: RecipientType;
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => String, { nullable: true }) email?: string;
  @Field(() => String, { nullable: true }) phone?: string | null;
  @Field(() => Int, { nullable: true }) routingOrder?: number;
  @Field(() => VerificationMethodEnum, { nullable: true }) verificationMethod?: VerificationMethod;
  @Field(() => Boolean, { nullable: true }) confirmSignerAndCopy?: boolean;
}

@InputType()
export class CorrectRecipientInput {
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => String, { nullable: true }) email?: string;
  @Field(() => String, { nullable: true }) phone?: string | null;
}

@InputType({ description: 'FR-05-050..052: one placement of a sender field' })
export class SenderFieldInput {
  @Field(() => ID, { nullable: true, description: 'Omit to create a field' }) id?: string;
  @Field(() => ID) documentId!: string;
  @Field(() => String, {
    nullable: true,
    description: 'An existing key places that value again; omit for a new key from the label',
  })
  key?: string | null;
  @Field(() => SenderFieldTypeEnum) type!: SenderFieldType;
  @Field(() => Int) page!: number;
  @Field(() => Float) x!: number;
  @Field(() => Float) y!: number;
  @Field(() => Float) width!: number;
  @Field(() => Float) height!: number;
  @Field(() => String) label!: string;
  @Field(() => Boolean, { nullable: true }) required?: boolean;
  @Field(() => String, { nullable: true }) placeholder?: string | null;
  @Field(() => Int, { nullable: true }) maxLength?: number | null;
  @Field(() => FieldStyleInput, { nullable: true, description: 'Omit for the default style' })
  style?: FieldStyleInput | null;
  @Field(() => Boolean, { nullable: true }) multiline?: boolean | null;
  @Field(() => Float, { nullable: true }) minValue?: number | null;
  @Field(() => Float, { nullable: true }) maxValue?: number | null;
  @Field(() => Int, { nullable: true }) decimals?: number | null;
  @Field(() => [String], { nullable: true }) options?: string[] | null;
  @Field(() => String, { nullable: true }) defaultValue?: string | null;
}

@InputType({ description: 'FR-05-059: a sender value by key; blank clears it' })
export class SenderValueInput {
  @Field(() => String) key!: string;
  @Field(() => String, { nullable: true }) value!: string | null;
}

@InputType()
export class FieldInput {
  @Field(() => ID, { nullable: true, description: 'Omit to create a field' }) id?: string;
  @Field(() => ID) documentId!: string;
  @Field(() => ID) recipientId!: string;
  @Field(() => FieldTypeEnum) type!: FieldType;
  @Field(() => Int) page!: number;
  @Field(() => Float) x!: number;
  @Field(() => Float) y!: number;
  @Field(() => Float) width!: number;
  @Field(() => Float) height!: number;
  @Field(() => Boolean, { nullable: true }) required?: boolean;
  @Field(() => String, { nullable: true }) label?: string | null;
  @Field(() => String, { nullable: true }) placeholder?: string | null;
  @Field(() => Int, { nullable: true }) maxLength?: number | null;
  @Field(() => FieldStyleInput, { nullable: true, description: 'Omit for the default style' })
  style?: FieldStyleInput | null;
  @Field(() => [String], { nullable: true, description: 'Lista: 2 to 20 options (FR-03-023)' })
  options?: string[] | null;
}
