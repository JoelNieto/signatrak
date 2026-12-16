import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import type * as s from './schema';

export type UserRow = InferSelectModel<typeof s.users>;
export type OrganizationRow = InferSelectModel<typeof s.organizations>;
export type MembershipRow = InferSelectModel<typeof s.memberships>;
export type InvitationRow = InferSelectModel<typeof s.invitations>;
export type EnvelopeRow = InferSelectModel<typeof s.envelopes>;
export type NewEnvelopeRow = InferInsertModel<typeof s.envelopes>;
export type DocumentRow = InferSelectModel<typeof s.documents>;
export type NewDocumentRow = InferInsertModel<typeof s.documents>;
export type RecipientRow = InferSelectModel<typeof s.recipients>;
export type NewRecipientRow = InferInsertModel<typeof s.recipients>;
export type FieldRow = InferSelectModel<typeof s.fields>;
export type NewFieldRow = InferInsertModel<typeof s.fields>;
/** A field a signer fills (FR-03-021): always has a recipient. */
export type SignerFieldRow = FieldRow & { filledBy: 'signer'; recipientId: string };
/** A sender field (FR-05-050): no recipient, always a key. */
export type SenderFieldRow = FieldRow & { filledBy: 'sender'; recipientId: null; key: string };
export type AuditEventRow = InferSelectModel<typeof s.auditEvents>;
export type VerificationCodeRow = InferSelectModel<typeof s.verificationCodes>;
export type SignerSessionRow = InferSelectModel<typeof s.signerSessions>;
export type ConsentRow = InferSelectModel<typeof s.consents>;
export type AdoptedSignatureRow = InferSelectModel<typeof s.adoptedSignatures>;
export type CompletedArtifactRow = InferSelectModel<typeof s.completedArtifacts>;
export type SealingJobRow = InferSelectModel<typeof s.sealingJobs>;
export type NotificationRow = InferSelectModel<typeof s.notifications>;
export type EmailSuppressionRow = InferSelectModel<typeof s.emailSuppressions>;
export type InAppNotificationRow = InferSelectModel<typeof s.inAppNotifications>;
export type TemplateRow = InferSelectModel<typeof s.templates>;
export type TemplateDocumentRow = InferSelectModel<typeof s.templateDocuments>;
export type TemplateRoleRow = InferSelectModel<typeof s.templateRoles>;
export type TemplateFieldRow = InferSelectModel<typeof s.templateFields>;
export type TemplateSignerFieldRow = TemplateFieldRow & { filledBy: 'signer'; roleId: string };
export type TemplateSenderFieldRow = TemplateFieldRow & {
  filledBy: 'sender';
  roleId: null;
  key: string;
};
export type WebhookSubscriptionRow = InferSelectModel<typeof s.webhookSubscriptions>;
export type WebhookDeliveryRow = InferSelectModel<typeof s.webhookDeliveries>;
