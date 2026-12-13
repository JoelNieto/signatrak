import {
  bigserial,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, timestamps, ts } from './columns';
import { organizations } from './accounts';
import { envelopes } from './envelopes';
import { sealingJobStatus } from './enums';

/**
 * FRD-06. Append-only (XR-05): the application never updates or deletes rows.
 * Each event stores the hash of the previous event of the same envelope, so the
 * chain is tamper-evident. A trigger refuses UPDATE and DELETE (FR-06-002,
 * migration 0003); TRUNCATE is left to the database owner for test resets.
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
    /** SHA-256 hex of the sealed PDF (FR-06-013). */
    finalHash: text('final_hash').notNull(),
    /** SHA-256 hex of the unsealed certificate copy (FR-06-034). */
    certificateHash: text('certificate_hash').notNull(),
    /** BR-06-04: Crockford base32, 12 characters, stored without dashes. */
    verificationCode: text('verification_code').notNull(),
    /** SHA-256 hex of the seal certificate (DER) used. */
    sealCertificateFingerprint: text('seal_certificate_fingerprint').notNull(),
    /** Set when the seal carries an RFC 3161 timestamp (FR-06-021). */
    timestampedAt: ts('timestamped_at'),
    sealedAt: ts('sealed_at').notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('completed_artifacts_envelope_uq').on(t.envelopeId),
    uniqueIndex('completed_artifacts_code_uq').on(t.verificationCode),
  ],
);

/**
 * FRD-06 (FR-06-040, FR-06-041). One sealing job per completed envelope; the
 * scheduler claims due jobs with FOR UPDATE SKIP LOCKED.
 */
export const sealingJobs = pgTable(
  'sealing_jobs',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    envelopeId: uuid('envelope_id')
      .notNull()
      .references(() => envelopes.id),
    status: sealingJobStatus('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
    lastError: text('last_error'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('sealing_jobs_envelope_uq').on(t.envelopeId),
    index('sealing_jobs_due_idx').on(t.status, t.nextAttemptAt),
  ],
);
