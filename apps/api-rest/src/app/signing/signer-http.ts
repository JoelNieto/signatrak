import type { SignerRequest } from '@signatrak/server/signing';

/** The parts of the HTTP request and response the signing transport uses. */
export interface HttpRequestLike {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}

export interface HttpResponseLike {
  setHeader(name: string, value: string | string[]): unknown;
}

export const SIGNER_COOKIE = 'st_signer';

function header(req: HttpRequestLike, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export function readCookie(req: HttpRequestLike, name: string): string | null {
  for (const part of (header(req, 'cookie') ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** The cookie is scoped to this link's path, so it is only ever sent back to it (FRD-04 "API surface"). */
export function cookiePath(token: string): string {
  return `/v1/signing/${encodeURIComponent(token)}`;
}

/**
 * The signer session cookie: HttpOnly, Secure, SameSite=Strict, scoped to the
 * link. No Max-Age: the server ends idle sessions after 30 minutes (FR-04-011).
 * Browsers accept Secure cookies from http://localhost, so local dev works.
 */
export function setSessionCookie(res: HttpResponseLike, token: string, secret: string): void {
  res.setHeader(
    'Set-Cookie',
    `${SIGNER_COOKIE}=${encodeURIComponent(secret)}; Path=${cookiePath(token)}; HttpOnly; Secure; SameSite=Strict`,
  );
}

/** Builds the service's view of a signer request: token, session secret and evidence (BR-04-11). */
export function signerRequest(req: HttpRequestLike, token: string): SignerRequest {
  return {
    token,
    sessionSecret: readCookie(req, SIGNER_COOKIE),
    ip: req.ip ?? req.socket?.remoteAddress ?? null,
    userAgent: header(req, 'user-agent')?.slice(0, 500) ?? null,
  };
}
