import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { envelopes, type EnvelopeRow, type Transaction } from '@signatrak/server/db';
import { isOrgAdmin, StateConflict, type Actor } from '@signatrak/server/core';
import type { AuditActor } from '@signatrak/server/audit';
import { canSenderDo, isUuid, type SenderAction } from '@signatrak/shared/domain';
import { visibleTo } from './envelope-filters';

/**
 * Sender actions are for the envelope's sender, Admins and Owners, and API
 * clients of the organization. Other members who can see an envelope (as a
 * recipient) cannot manage it.
 */
export function canManage(actor: Actor, envelope: Pick<EnvelopeRow, 'senderId'>): boolean {
  return actor.kind === 'api' || isOrgAdmin(actor) || envelope.senderId === actor.userId;
}

/**
 * Loads and row-locks an envelope for a sender action inside `tx`. Not visible
 * (including other tenants, XR-03) → not found; visible but not manageable →
 * forbidden; action not allowed in the current status → conflict.
 *
 * The row lock serializes edits, send and post-send actions on one envelope, so
 * an edit can never land after the send that locked the documents (BR-03-07).
 */
export async function lockEnvelopeFor(
  tx: Transaction,
  actor: Actor,
  envelopeId: string,
  /** null: any status (the caller checks it itself). */
  action: SenderAction | null,
): Promise<EnvelopeRow> {
  if (!isUuid(envelopeId)) throw new NotFoundException();
  const [row] = await tx
    .select()
    .from(envelopes)
    .where(and(visibleTo(actor), eq(envelopes.id, envelopeId)))
    .for('update', { of: envelopes });
  if (!row) throw new NotFoundException();
  if (!canManage(actor, row)) throw new ForbiddenException();
  if (action && !canSenderDo(row.status, action)) {
    const draftOnly = action === 'edit' || action === 'delete' || action === 'send';
    throw new StateConflict(draftOnly ? 'envelopeNotDraft' : 'actionNotAllowed', {
      status: row.status,
      action,
    });
  }
  return row;
}

/** Marks the envelope as touched: drives the list order (FR-03-060) and draft retention (BR-03-12). */
export async function touchEnvelope(tx: Transaction, envelopeId: string): Promise<EnvelopeRow> {
  const [row] = await tx
    .update(envelopes)
    .set({ lastActivityAt: sql`now()`, updatedAt: sql`now()` })
    .where(eq(envelopes.id, envelopeId))
    .returning();
  return row;
}

export function auditActorFor(actor: Actor): AuditActor {
  return actor.kind === 'member'
    ? { kind: 'member', userId: actor.userId }
    : { kind: 'api', apiKeyId: actor.apiKeyId };
}
