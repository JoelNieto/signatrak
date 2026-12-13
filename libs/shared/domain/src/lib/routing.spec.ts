import { describe, expect, it } from 'vitest';
import { activeSigners, currentRoutingOrder, signersToNotify } from './routing';
import type { RoutingRecipient } from './routing';

const r = (
  id: string,
  routingOrder: number,
  status: RoutingRecipient['status'] = 'pending',
  type: RoutingRecipient['type'] = 'signer',
): RoutingRecipient => ({ id, routingOrder, status, type });
const ids = (xs: RoutingRecipient[]) => xs.map((x) => x.id);

describe('routing', () => {
  it('notifies everyone at once when routing is off', () => {
    expect(
      ids(signersToNotify([r('A', 1), r('B', 2), r('CC', 1, 'pending', 'cc')], false)),
    ).toEqual(['A', 'B']);
  });

  it('AC-03-05: with A=1 and B=2 only A is notified, B after A signs', () => {
    expect(ids(signersToNotify([r('A', 1), r('B', 2)], true))).toEqual(['A']);
    expect(ids(signersToNotify([r('A', 1, 'signed'), r('B', 2)], true))).toEqual(['B']);
  });

  it('AC-03-06: with A=1, B=1, C=2, C waits until B also signs', () => {
    const afterA = [r('A', 1, 'signed'), r('B', 1, 'sent'), r('C', 2)];
    expect(ids(signersToNotify(afterA, true))).toEqual([]);
    expect(ids(activeSigners(afterA, true))).toEqual(['B']);
    const afterB = [r('A', 1, 'signed'), r('B', 1, 'signed'), r('C', 2)];
    expect(ids(signersToNotify(afterB, true))).toEqual(['C']);
  });

  it('returns null when every signer has finished', () => {
    expect(currentRoutingOrder([r('A', 1, 'signed')], true)).toBeNull();
  });
});
