import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import type * as s from './schema';

export type UserRow = InferSelectModel<typeof s.users>;
export type OrganizationRow = InferSelectModel<typeof s.organizations>;
export type MembershipRow = InferSelectModel<typeof s.memberships>;
export type EnvelopeRow = InferSelectModel<typeof s.envelopes>;
export type NewEnvelopeRow = InferInsertModel<typeof s.envelopes>;
export type DocumentRow = InferSelectModel<typeof s.documents>;
export type NewDocumentRow = InferInsertModel<typeof s.documents>;
export type RecipientRow = InferSelectModel<typeof s.recipients>;
export type NewRecipientRow = InferInsertModel<typeof s.recipients>;
export type FieldRow = InferSelectModel<typeof s.fields>;
export type NewFieldRow = InferInsertModel<typeof s.fields>;
export type AuditEventRow = InferSelectModel<typeof s.auditEvents>;
export type VerificationCodeRow = InferSelectModel<typeof s.verificationCodes>;
export type SignerSessionRow = InferSelectModel<typeof s.signerSessions>;
export type ConsentRow = InferSelectModel<typeof s.consents>;
export type AdoptedSignatureRow = InferSelectModel<typeof s.adoptedSignatures>;
