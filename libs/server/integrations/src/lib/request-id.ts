import { randomUUID } from 'node:crypto';

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  requestId?: string;
}

interface ResponseLike {
  setHeader(name: string, value: string): unknown;
}

const CLIENT_ID = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * FR-08-066: every response carries `X-Request-Id`. A well-formed id the
 * client sent is kept, so it can match its own logs; otherwise a new one.
 */
export function requestIds() {
  return (req: RequestLike, res: ResponseLike, next: () => void): void => {
    const raw = req.headers['x-request-id'];
    const given = Array.isArray(raw) ? raw[0] : raw;
    const id = given && CLIENT_ID.test(given) ? given : randomUUID();
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  };
}
