import { describe, expect, it } from 'vitest';
import { hashAuditEvent, verifyAuditChain, type ChainedEvent } from './audit-chain';
import { canonicalJson } from './canonical-json';

const chain = (n: number): ChainedEvent[] => {
  const events: ChainedEvent[] = [];
  let previousHash: string | null = null;
  for (let i = 0; i < n; i++) {
    const content = {
      envelopeId: 'e1',
      type: i === 0 ? 'envelope.sent' : 'recipient.reminded',
      actor: { kind: 'system' as const },
      occurredAt: new Date(Date.UTC(2026, 11, 13, 10, i)),
      payload: { n: i },
    };
    const hash = hashAuditEvent(content, previousHash);
    events.push({ ...content, previousHash, hash });
    previousHash = hash;
  }
  return events;
};

describe('canonicalJson', () => {
  it('ignores key order and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: undefined, b: [{ z: 1, y: 2 }] } })).toBe(
      '{"a":{"b":[{"y":2,"z":1}],"d":2},"b":1}',
    );
  });
});

describe('audit chain (XR-05)', () => {
  it('verifies an untouched chain', () => {
    expect(verifyAuditChain(chain(4))).toEqual({ valid: true });
  });

  it('detects an edited payload', () => {
    const events = chain(4);
    events[1] = { ...events[1], payload: { n: 99 } };
    expect(verifyAuditChain(events)).toMatchObject({ valid: false, brokenAt: 1 });
  });

  it('detects a removed event', () => {
    const events = chain(4);
    events.splice(2, 1);
    expect(verifyAuditChain(events)).toMatchObject({ valid: false, brokenAt: 2 });
  });

  it('detects reordering', () => {
    const events = chain(3);
    [events[1], events[2]] = [events[2], events[1]];
    expect(verifyAuditChain(events)).toMatchObject({ valid: false, brokenAt: 1 });
  });
});
