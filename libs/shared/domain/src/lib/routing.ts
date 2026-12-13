import type { RecipientStatus, RecipientType } from './enums';

export interface RoutingRecipient {
  id: string;
  type: RecipientType;
  status: RecipientStatus;
  routingOrder: number;
}

const FINISHED: readonly RecipientStatus[] = ['signed', 'declined'];

/**
 * The routing order whose turn is current: the lowest order among signers who
 * have not signed yet. Equal numbers act in parallel (FR-03-013, AC-03-05/06).
 * Returns null when every signer has finished.
 */
export function currentRoutingOrder(
  recipients: readonly RoutingRecipient[],
  routingEnabled: boolean,
): number | null {
  const open = recipients.filter((r) => r.type === 'signer' && !FINISHED.includes(r.status));
  if (open.length === 0) return null;
  if (!routingEnabled) return 0;
  return Math.min(...open.map((r) => r.routingOrder));
}

/**
 * Signers whose turn has started and who have not finished. These are the
 * recipients that can sign now and that reminders go to (BR-03-09).
 */
export function activeSigners<T extends RoutingRecipient>(
  recipients: readonly T[],
  routingEnabled: boolean,
): T[] {
  const order = currentRoutingOrder(recipients, routingEnabled);
  if (order === null) return [];
  return recipients.filter(
    (r) =>
      r.type === 'signer' &&
      !FINISHED.includes(r.status) &&
      (!routingEnabled || r.routingOrder === order),
  );
}

/**
 * Signers that must be notified now: active signers still in Pendiente.
 * Call after send and after every signature to move routing forward.
 */
export function signersToNotify<T extends RoutingRecipient>(
  recipients: readonly T[],
  routingEnabled: boolean,
): T[] {
  return activeSigners(recipients, routingEnabled).filter((r) => r.status === 'pending');
}
