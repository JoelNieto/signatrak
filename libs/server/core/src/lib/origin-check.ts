import type { RequestHeaders } from './session-authenticator';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * FR-01-016: a state-changing request that carries cookies must come from the
 * web app's origin. Requests without cookies (API clients, FRD-08) are not
 * affected, and neither are reads.
 */
export function isCrossSiteWrite(
  method: string,
  headers: RequestHeaders,
  webOrigin: string,
): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return false;
  if (!first(headers['cookie'])) return false;
  return !isTrustedOrigin(headers, webOrigin);
}

/** True when the Origin (or, failing that, the Referer) is the web app. */
export function isTrustedOrigin(headers: RequestHeaders, webOrigin: string): boolean {
  const origin = first(headers['origin']) ?? first(headers['referer']);
  if (!origin || origin === 'null') return false;
  try {
    return new URL(origin).origin === new URL(webOrigin).origin;
  } catch {
    return false;
  }
}

interface MiddlewareRequest {
  method: string;
  headers: RequestHeaders;
}
interface MiddlewareResponse {
  status(code: number): { json(body: unknown): unknown };
}

/** Express-style middleware for both API apps (FR-01-016). */
export function refuseCrossSiteWrites(webOrigin: string) {
  return (req: MiddlewareRequest, res: MiddlewareResponse, next: () => void): void => {
    if (isCrossSiteWrite(req.method, req.headers, webOrigin)) {
      res.status(403).json({
        statusCode: 403,
        error: 'Forbidden',
        message: 'invalidOrigin',
        reason: 'invalidOrigin',
        params: {},
      });
      return;
    }
    next();
  };
}
