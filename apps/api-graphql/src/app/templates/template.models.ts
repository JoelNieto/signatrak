import { Field, Float, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import type { FieldType, RecipientType, VerificationMethod } from '@signatrak/shared/domain';
import {
  FieldStyleInput,
  FieldStyleModel,
  FieldTypeEnum,
  PageSizeModel,
  RecipientTypeEnum,
  SenderFieldModel,
  SenderValueInput,
  VerificationMethodEnum,
} from '../envelopes/envelope.models';

/* FRD-05 "API surface": thin types over the template rows and service results. */

export const TemplateGapEnum = { noDocument: 'noDocument', noSignerRole: 'noSignerRole' } as const;
export const TemplateScopeEnum = { mine: 'mine', shared: 'shared' } as const;
registerEnumType(TemplateGapEnum, {
  name: 'TemplateGap',
  description: 'FR-05-004: what a template lacks before it can be used',
});
registerEnumType(TemplateScopeEnum, { name: 'TemplateScope' });

@ObjectType('TemplateRoleSummary')
export class TemplateRoleSummaryModel {
  @Field(() => ID) id!: string;
  @Field(() => String, { description: 'BR-05-08: stable within the template' }) key!: string;
  @Field(() => String) name!: string;
  @Field(() => RecipientTypeEnum) type!: RecipientType;
}

@ObjectType('TemplateDocument')
export class TemplateDocumentModel {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  @Field(() => Int) order!: number;
  @Field(() => Int) pageCount!: number;
  @Field(() => [PageSizeModel]) pages!: PageSizeModel[];
  @Field(() => Boolean) hasExistingSignatures!: boolean;
}

@ObjectType('TemplateRole')
export class TemplateRoleModel {
  @Field(() => ID) id!: string;
  @Field(() => String) key!: string;
  @Field(() => String) name!: string;
  @Field(() => RecipientTypeEnum) type!: RecipientType;
  @Field(() => Int) routingOrder!: number;
  @Field(() => VerificationMethodEnum) verificationMethod!: VerificationMethod;
  @Field(() => String, { nullable: true, description: 'FR-05-011' }) fixedName!: string | null;
  @Field(() => String, { nullable: true }) fixedEmail!: string | null;
  @Field(() => String, { nullable: true }) fixedPhone!: string | null;
  @Field(() => String, { nullable: true }) colour!: string | null;
}

@ObjectType('TemplateField')
export class TemplateFieldModel {
  @Field(() => ID) id!: string;
  @Field(() => ID) documentId!: string;
  @Field(() => ID) roleId!: string;
  @Field(() => FieldTypeEnum) type!: FieldType;
  @Field(() => Int) page!: number;
  @Field(() => Float) x!: number;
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

@ObjectType('Template')
export class TemplateModel {
  @Field(() => ID) id!: string;
  @Field(() => String) name!: string;
  @Field(() => String, { nullable: true }) description!: string | null;
  @Field(() => Boolean) shared!: boolean;
  @Field(() => ID) ownerId!: string;
  @Field(() => String) ownerName!: string;
  @Field(() => String, { nullable: true, description: 'Empty: "Por favor firme: {título}"' })
  defaultSubject!: string | null;
  @Field(() => String, { nullable: true }) defaultMessage!: string | null;
  @Field(() => Int, { nullable: true, description: 'Empty: the organization default (BR-05-06)' })
  expiryDays!: number | null;
  @Field(() => Boolean, { nullable: true }) reminderEnabled!: boolean | null;
  @Field(() => Int, { nullable: true }) reminderIntervalDays!: number | null;
  @Field(() => Boolean) routingEnabled!: boolean;
  @Field(() => Int) timesUsed!: number;
  @Field(() => Date) createdAt!: Date;
  @Field(() => Date) updatedAt!: Date;
  @Field(() => Int) documentCount!: number;
  @Field(() => [TemplateGapEnum]) gaps!: string[];
  @Field(() => Boolean, { description: 'BR-05-02' }) canEdit!: boolean;
  @Field(() => [TemplateRoleSummaryModel]) roleSummaries!: TemplateRoleSummaryModel[];
}

@ObjectType('TemplateDetail')
export class TemplateDetailModel extends TemplateModel {
  @Field(() => [TemplateDocumentModel]) documents!: TemplateDocumentModel[];
  @Field(() => [TemplateRoleModel]) roles!: TemplateRoleModel[];
  @Field(() => [TemplateFieldModel]) fields!: TemplateFieldModel[];
  @Field(() => [SenderFieldModel], { description: 'FR-05-050' }) senderFields!: SenderFieldModel[];
}

@ObjectType('DroppedRole')
export class DroppedRoleModel {
  @Field(() => String) key!: string;
  @Field(() => String) name!: string;
  @Field(() => Int) fieldCount!: number;
}

@ObjectType('UseTemplateResult')
export class UseTemplateResultModel {
  @Field(() => ID) envelopeId!: string;
  @Field(() => [DroppedRoleModel], { description: 'FR-05-033' }) droppedRoles!: DroppedRoleModel[];
}

@InputType()
export class TemplateFilterInput {
  @Field(() => TemplateScopeEnum, { nullable: true }) scope?: 'mine' | 'shared';
  @Field(() => String, { nullable: true }) search?: string;
}

@InputType()
export class CreateTemplateInput {
  @Field(() => String) name!: string;
  @Field(() => String, { nullable: true }) description?: string | null;
}

@InputType()
export class UpdateTemplateInput {
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => String, { nullable: true }) description?: string | null;
  @Field(() => String, { nullable: true }) subject?: string | null;
  @Field(() => String, { nullable: true }) message?: string | null;
  @Field(() => Int, { nullable: true }) expiryDays?: number | null;
  @Field(() => Boolean, { nullable: true }) reminderEnabled?: boolean | null;
  @Field(() => Int, { nullable: true }) reminderIntervalDays?: number | null;
  @Field(() => Boolean, { nullable: true }) routingEnabled?: boolean;
}

@InputType()
export class TemplateRoleInput {
  @Field(() => String) name!: string;
  @Field(() => RecipientTypeEnum) type!: RecipientType;
  @Field(() => Int, { nullable: true }) routingOrder?: number;
  @Field(() => VerificationMethodEnum, { nullable: true }) verificationMethod?: VerificationMethod;
  @Field(() => String, { nullable: true }) fixedName?: string | null;
  @Field(() => String, { nullable: true }) fixedEmail?: string | null;
  @Field(() => String, { nullable: true }) fixedPhone?: string | null;
}

@InputType()
export class TemplateRolePatchInput {
  @Field(() => String, { nullable: true }) name?: string;
  @Field(() => RecipientTypeEnum, { nullable: true }) type?: RecipientType;
  @Field(() => Int, { nullable: true }) routingOrder?: number;
  @Field(() => VerificationMethodEnum, { nullable: true }) verificationMethod?: VerificationMethod;
  @Field(() => String, { nullable: true }) fixedName?: string | null;
  @Field(() => String, { nullable: true }) fixedEmail?: string | null;
  @Field(() => String, { nullable: true }) fixedPhone?: string | null;
}

@InputType()
export class TemplateFieldInput {
  @Field(() => ID, { nullable: true, description: 'Omit to create a field' }) id?: string;
  @Field(() => ID) documentId!: string;
  @Field(() => ID) roleId!: string;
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

@InputType()
export class RoleFillInput {
  @Field(() => String) key!: string;
  @Field(() => String, { nullable: true }) name?: string | null;
  @Field(() => String, { nullable: true }) email?: string | null;
  @Field(() => String, { nullable: true }) phone?: string | null;
}

@InputType()
export class UseTemplateInput {
  @Field(() => [RoleFillInput]) fills!: RoleFillInput[];
  @Field(() => Boolean, { nullable: true, description: 'BR-03-05' }) confirmSignerAndCopy?: boolean;
  @Field(() => [SenderValueInput], {
    nullable: true,
    description: 'FR-05-053, FR-05-059: sender values by key; a key left out takes its default',
  })
  fields?: SenderValueInput[];
}
