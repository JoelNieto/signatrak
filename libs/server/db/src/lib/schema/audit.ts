import { bigserial, index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { id, timestamps, ts } from './columns';
import { organizations } from './accounts';
import { envelopes } from './envelopes';

/**
 * FRD-06. Append-only (XR-05): the application never updates or deletes rows.
 * Each event stores the hash of the previous event of the same envelope, so the
 * chain is tamper-evident. A database trigger enforcing append-only is added
 * with the FRD-06 migration.
 */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: id(),
    /** Monotonic order within the whole table; used to rebuild the chain. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id),
    type: text('type').notNull(),
    /** { kind: 'member' | 'signer' | 'system' | 'api', id, name, email } */
    actor: jsonb('actor').notNull(),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    payload: jsonb('payload').notNull().default({}),
    previousHash: text('previous_hash'),
    hash: text('hash').notNull(),
  },
  (t) => [
    index('audit_events_envelope_idx').on(t.envelopeId, t.seq),
    uniqueIndex('audit_events_seq_uq').on(t.seq),
  ],
);

/** FRD-06. The sealed output of a completed envelope. */
export const completedArtifacts = pgTable(
  'completed_artifacts',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id),
    sealedPdfStorageKey: text('sealed_pdf_storage_key').notNull(),
    certificateStorageKey: text('certificate_storage_key').notNull(),
    finalHash: text('final_hash').notNull(),
    verificationCode: text('verification_code').notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('completed_artifacts_envelope_uq').on(t.envelopeId),
    uniqueIndex('completed_artifacts_code_uq').on(t.verificationCode),
  ],
);
