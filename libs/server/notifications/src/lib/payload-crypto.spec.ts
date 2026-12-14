import { describe, expect, it } from 'vitest';
import { PayloadCipher } from './payload-crypto';

const key = Buffer.alloc(32, 9).toString('base64');

describe('PayloadCipher (BR-07-01)', () => {
  it('round-trips a payload, and the stored bytes hold no link or code', () => {
    const cipher = new PayloadCipher(key);
    const payload = { code: '482913', signingUrl: 'https://app.signatrak.app/firmar/abc' };
    const sealed = cipher.encrypt('row-1', payload);
    expect(sealed.toString('latin1')).not.toContain('482913');
    expect(sealed.toString('latin1')).not.toContain('firmar');
    expect(cipher.decrypt('row-1', sealed)).toEqual(payload);
  });

  it('does not open on another row or with another key', () => {
    const sealed = new PayloadCipher(key).encrypt('row-1', { code: '1' });
    expect(() => new PayloadCipher(key).decrypt('row-2', sealed)).toThrow();
    expect(() =>
      new PayloadCipher(Buffer.alloc(32, 1).toString('base64')).decrypt('row-1', sealed),
    ).toThrow();
  });

  it('refuses a key that is not 32 bytes', () => {
    expect(() => new PayloadCipher(Buffer.alloc(16).toString('base64'))).toThrow(/32 bytes/);
  });
});
