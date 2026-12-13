import { describe, expect, it } from 'vitest';
import { hashSigningToken, SigningLinks } from './signing-links';

const links = new SigningLinks({
  SIGNING_TOKEN_SECRET: 'x'.repeat(32),
  WEB_ORIGIN: 'https://app.signatrak.test/',
});

const R1 = '0193c0de-7a1b-7c2d-8e3f-4a5b6c7d8e9f';
const R2 = '0193c0de-7a1b-7c2d-8e3f-4a5b6c7d8ea0';

describe('SigningLinks (FR-03-041, FR-03-053)', () => {
  it('rebuilds the same link for the same recipient and version', () => {
    const a = links.linkFor(R1, 1);
    expect(links.linkFor(R1, 1)).toEqual(a);
    expect(a.url).toBe(`https://app.signatrak.test/firmar/${a.token}`);
    expect(a.tokenHash).toBe(hashSigningToken(a.token));
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{22}\.1\.[A-Za-z0-9_-]{43}$/);
  });

  it('a new token version gives a different link', () => {
    expect(links.linkFor(R1, 2).token).not.toBe(links.linkFor(R1, 1).token);
    expect(links.linkFor(R2, 1).token).not.toBe(links.linkFor(R1, 1).token);
  });

  it('FR-04-003: reads the recipient and version back from an authentic token', () => {
    expect(links.parse(links.linkFor(R1, 3).token)).toEqual({ recipientId: R1, tokenVersion: 3 });
  });

  it('rejects forged, swapped or malformed tokens', () => {
    const [id, , mac] = links.linkFor(R1, 1).token.split('.');
    const other = links.linkFor(R2, 1).token.split('.')[0];
    expect(links.parse(`${id}.2.${mac}`)).toBeNull();
    expect(links.parse(`${other}.1.${mac}`)).toBeNull();
    expect(links.parse('abc')).toBeNull();
    expect(links.parse(`${id}.0.${mac}`)).toBeNull();
    const forged = new SigningLinks({ SIGNING_TOKEN_SECRET: 'y'.repeat(32), WEB_ORIGIN: 'x' });
    expect(links.parse(forged.linkFor(R1, 1).token)).toBeNull();
  });
});
