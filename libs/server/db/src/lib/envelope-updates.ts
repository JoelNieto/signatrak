import { sql } from 'drizzle-orm';
import type { DatabaseExecutor } from './client';

/** Postgres channel carrying `{ organizationId, envelopeId }` for live status (FR-03-051). */
export const ENVELOPE_UPDATED_CHANNEL = 'envelope_updated';

export interface EnvelopeUpdatedPayload {
  organizationId: string;
  envelopeId: string;
}

/**
 * Announces that an envelope changed. NOTIFY is transactional: listeners hear
 * it only if the surrounding transaction commits, and from any API process.
 */
export async function notifyEnvelopeUpdated(
  exec: DatabaseExecutor,
  payload: EnvelopeUpdatedPayload,
): Promise<void> {
  await exec.execute(
    sql`select pg_notify(${ENVELOPE_UPDATED_CHANNEL}, ${JSON.stringify(payload)})`,
  );
}
