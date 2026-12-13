import { describe, expect, it } from 'vitest';
import { hashSigningToken, SigningLinks } from './signing-links';

const links = new SigningLinks({
  SIGNING_TOKEN_SECRET: 'x'.repeat(32),
  WEB_ORIGIN: 'https://app.signatrak.test/',
});

describe('SigningLinks (FR-03-041, FR-03-053)', () => {
  it('rebuilds the same link for the same recipient and version', () => {
    const a = links.linkFor('r1', 1);
    expect(links.linkFor('r1', 1)).toEqual(a);
    expect(a.url).toBe(`https://app.signatrak.test/firmar/${a.token}`);
    expect(a.tokenHash).toBe(hashSigningToken(a.token));
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('a new token version gives an unrelated link', () => {
    expect(links.linkFor('r1', 2).token).not.toBe(links.linkFor('r1', 1).token);
    expect(links.linkFor('r2', 1).token).not.toBe(links.linkFor('r1', 1).token);
  });
});
