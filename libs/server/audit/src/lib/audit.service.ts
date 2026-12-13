import { Inject, Injectable } from '@nestjs/common';
import { asc, desc, eq, sql } from 'drizzle-orm';
import {
  auditEvents,
  type AuditEventRow,
  type Database,
  type DatabaseExecutor,
} from '@signatrak/server/db';
import { DATABASE } from '@signatrak/server/core';
import {
  hashAuditEvent,
  verifyAuditChain,
  type AuditActor,
  type AuditEventContent,
  type ChainCheck,
} from './audit-chain';
import type { EnvelopeAuditEvent } from './audit-events';

export interface RecordAuditEvent {
  organizationId: string;
  envelopeId: string;
  type: EnvelopeAuditEvent | (string & {});
  actor: AuditActor;
  payload?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Writes the append-only audit trail (XR-05). Always call inside the same
 * transaction as the state change it records, so both commit or neither does.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async record(tx: DatabaseExecutor, input: RecordAuditEvent): Promise<AuditEventRow> {
    // FR-06-003: serialize writers per envelope so each event chains to the true latest one.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${input.envelopeId}, 0))`);
    const [last] = await tx
      .select({ hash: auditEvents.hash })
      .from(auditEvents)
      .where(eq(auditEvents.envelopeId, input.envelopeId))
      .orderBy(desc(auditEvents.seq))
      .limit(1);

    const occurredAt = new Date(); // ms precision: round-trips through timestamptz unchanged
    const content: AuditEventContent = {
      envelopeId: input.envelopeId,
      type: input.type,
      actor: input.actor,
      occurredAt,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
      payload: input.payload ?? {},
    };
    const previousHash = last?.hash ?? null;
    const [row] = await tx
      .insert(auditEvents)
      .values({
        organizationId: input.organizationId,
        envelopeId: input.envelopeId,
        type: content.type,
        actor: content.actor,
        occurredAt,
        ip: content.ip,
        userAgent: content.userAgent,
        payload: content.payload,
        previousHash,
        hash: hashAuditEvent(content, previousHash),
      })
      .returning();
    return row;
  }

  /** The envelope's trail, oldest first, scoped by organization (XR-03). */
  list(organizationId: string, envelopeId: string): Promise<AuditEventRow[]> {
    return this.db
      .select()
      .from(auditEvents)
      .where(
        sql`${auditEvents.organizationId} = ${organizationId} and ${auditEvents.envelopeId} = ${envelopeId}`,
      )
      .orderBy(asc(auditEvents.seq));
  }

  /** FR-06-005: whether the envelope's stored events still form an intact chain. */
  async verify(organizationId: string, envelopeId: string): Promise<ChainCheck> {
    return verifyChainOf(await this.list(organizationId, envelopeId));
  }
}

/** Checks stored rows (oldest first) with the chain rules of `verifyAuditChain`. */
export function verifyChainOf(rows: readonly AuditEventRow[]): ChainCheck {
  return verifyAuditChain(
    rows.map((row) => ({
      envelopeId: row.envelopeId,
      type: row.type,
      actor: row.actor as AuditActor,
      occurredAt: row.occurredAt,
      ip: row.ip,
      userAgent: row.userAgent,
      payload: (row.payload ?? {}) as Record<string, unknown>,
      previousHash: row.previousHash,
      hash: row.hash,
    })),
  );
}
