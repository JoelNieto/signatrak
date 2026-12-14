import { createHmac, timingSafeEqual } from 'node:crypto';

const PERIOD_MS = 30_000;

function codeAt(key: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = (h[h.length - 1] ?? 0) & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/**
 * RFC 6238 (SHA-1, 6 digits, 30 s, one step either side), the same codes
 * Better Auth's two-factor plugin accepts. The key is the decrypted secret's
 * bytes, which the authenticator app received base32-encoded.
 */
export function totpMatches(secret: string, code: string, now = Date.now()): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  const key = Buffer.from(secret, 'utf8');
  const step = Math.floor(now / PERIOD_MS);
  return [step - 1, step, step + 1].some((s) =>
    timingSafeEqual(Buffer.from(codeAt(key, s)), Buffer.from(code)),
  );
}
