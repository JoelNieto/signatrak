import { relations } from 'drizzle-orm';
import { memberships, organizations, users } from './accounts';
import { documents, envelopes, fields, recipients } from './envelopes';
import { auditEvents, completedArtifacts } from './audit';
import { adoptedSignatures, consents, signerSessions, verificationCodes } from './signing';

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(memberships),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  memberships: many(memberships),
  envelopes: many(envelopes),
}));

export const membershipsRelations = relations(memberships, ({ one }) => ({
  organization: one(organizations, {
    fields: [memberships.organizationId],
    references: [organizations.id],
  }),
  user: one(users, { fields: [memberships.userId], references: [users.id] }),
}));

export const envelopesRelations = relations(envelopes, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [envelopes.organizationId],
    references: [organizations.id],
  }),
  sender: one(users, { fields: [envelopes.senderId], references: [users.id] }),
  documents: many(documents),
  recipients: many(recipients),
  fields: many(fields),
  auditEvents: many(auditEvents),
  completedArtifact: one(completedArtifacts),
}));

export const documentsRelations = relations(documents, ({ one, many }) => ({
  envelope: one(envelopes, { fields: [documents.envelopeId], references: [envelopes.id] }),
  fields: many(fields),
}));

export const recipientsRelations = relations(recipients, ({ one, many }) => ({
  envelope: one(envelopes, { fields: [recipients.envelopeId], references: [envelopes.id] }),
  fields: many(fields),
}));

export const fieldsRelations = relations(fields, ({ one }) => ({
  envelope: one(envelopes, { fields: [fields.envelopeId], references: [envelopes.id] }),
  document: one(documents, { fields: [fields.documentId], references: [documents.id] }),
  recipient: one(recipients, { fields: [fields.recipientId], references: [recipients.id] }),
}));

export const auditEventsRelations = relations(auditEvents, ({ one }) => ({
  envelope: one(envelopes, { fields: [auditEvents.envelopeId], references: [envelopes.id] }),
}));

export const completedArtifactsRelations = relations(completedArtifacts, ({ one }) => ({
  envelope: one(envelopes, {
    fields: [completedArtifacts.envelopeId],
    references: [envelopes.id],
  }),
}));

export const verificationCodesRelations = relations(verificationCodes, ({ one }) => ({
  recipient: one(recipients, {
    fields: [verificationCodes.recipientId],
    references: [recipients.id],
  }),
}));

export const signerSessionsRelations = relations(signerSessions, ({ one }) => ({
  recipient: one(recipients, { fields: [signerSessions.recipientId], references: [recipients.id] }),
}));

export const consentsRelations = relations(consents, ({ one }) => ({
  recipient: one(recipients, { fields: [consents.recipientId], references: [recipients.id] }),
}));

export const adoptedSignaturesRelations = relations(adoptedSignatures, ({ one }) => ({
  recipient: one(recipients, {
    fields: [adoptedSignatures.recipientId],
    references: [recipients.id],
  }),
}));
