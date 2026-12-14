import { describe, expect, it } from 'vitest';
import { isCrossSiteWrite, isTrustedOrigin } from './origin-check';

const WEB = 'http://localhost:4200';

describe('FR-01-016: cross-site writes with cookies are refused', () => {
  it('lets the web app write', () => {
    expect(isCrossSiteWrite('POST', { cookie: 'a=1', origin: WEB }, WEB)).toBe(false);
  });

  it('refuses another origin, a null origin and a missing one when cookies come along', () => {
    expect(isCrossSiteWrite('POST', { cookie: 'a=1', origin: 'https://evil.example' }, WEB)).toBe(
      true,
    );
    expect(isCrossSiteWrite('POST', { cookie: 'a=1', origin: 'null' }, WEB)).toBe(true);
    expect(isCrossSiteWrite('DELETE', { cookie: 'a=1' }, WEB)).toBe(true);
  });

  it('ignores reads and cookie-less calls (API clients)', () => {
    expect(isCrossSiteWrite('GET', { cookie: 'a=1', origin: 'https://evil.example' }, WEB)).toBe(
      false,
    );
    expect(isCrossSiteWrite('POST', { origin: 'https://evil.example' }, WEB)).toBe(false);
  });

  it('falls back to the Referer', () => {
    expect(isTrustedOrigin({ referer: `${WEB}/sobres/1` }, WEB)).toBe(true);
    expect(isTrustedOrigin({ referer: 'not a url' }, WEB)).toBe(false);
  });
});
