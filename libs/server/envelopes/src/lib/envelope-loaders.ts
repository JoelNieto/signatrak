import DataLoader from 'dataloader';
import type { DocumentRow, FieldRow, RecipientRow } from '@signatrak/server/db';
import type { Actor } from '@signatrak/server/core';
import { recipientDeliveryOf, type RecipientDeliveryStatus } from '@signatrak/shared/domain';
import type { EnvelopesService } from './envelopes.service';

function groupBy<T>(rows: T[], key: (row: T) => string, ids: readonly string[]): T[][] {
  const map = new Map<string, T[]>(ids.map((id) => [id, []]));
  for (const row of rows) map.get(key(row))?.push(row);
  return ids.map((id) => map.get(id) ?? []);
}

/**
 * Per-request DataLoaders for envelope children (avoids N+1 on nested queries).
 * Create one set per request; never share across requests or tenants.
 */
export function createEnvelopeLoaders(service: EnvelopesService, actor: Actor) {
  const org = actor.organizationId;
  return {
    documentsByEnvelope: new DataLoader<string, DocumentRow[]>(async (ids) =>
      groupBy(await service.documentsFor(org, ids), (r) => r.envelopeId, ids),
    ),
    recipientsByEnvelope: new DataLoader<string, RecipientRow[]>(async (ids) =>
      groupBy(await service.recipientsFor(org, ids), (r) => r.envelopeId, ids),
    ),
    fieldsByEnvelope: new DataLoader<string, FieldRow[]>(async (ids) =>
      groupBy(await service.fieldsFor(org, ids), (r) => r.envelopeId, ids),
    ),
    /** FR-07-022: Enviado, Entregado or Rebotado for each recipient's last request. */
    deliveryByRecipient: new DataLoader<string, RecipientDeliveryStatus | null>(async (ids) => {
      const statuses = await service.deliveryFor(org, ids);
      return ids.map((id) => {
        const status = statuses.get(id);
        return status ? recipientDeliveryOf(status) : null;
      });
    }),
    signableByActor: new DataLoader<string, boolean>(async (ids) => {
      const signable = await service.signableBy(actor, ids);
      return ids.map((id) => signable.has(id));
    }),
  };
}

export type EnvelopeLoaders = ReturnType<typeof createEnvelopeLoaders>;
