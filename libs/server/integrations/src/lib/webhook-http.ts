import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { isPrivateAddress, WEBHOOK_TIMEOUT_MS, webhookUrlProblem } from '@signatrak/shared/domain';

export interface WebhookResponse {
  /** HTTP status, or null when no response arrived. */
  status: number | null;
  /** Short reason for a failure: `timeout`, `privateAddress`, a network error code, or the start of the body. */
  error: string | null;
  durationMs: number;
}

export type Resolve = (host: string) => Promise<LookupAddress[]>;

/** Tests swap DNS for a fixed table. */
export const WEBHOOK_RESOLVER = Symbol('WEBHOOK_RESOLVER');

const resolveAll: Resolve = (host) =>
  new Promise((resolve, reject) =>
    dnsLookup(host, { all: true, verbatim: true }, (error, addresses) =>
      error ? reject(error) : resolve(addresses),
    ),
  );

export class PrivateAddressError extends Error {
  constructor() {
    super('privateAddress');
  }
}

/**
 * Webhook HTTP (FR-08-040, FR-08-044, BR-08-07). Every name is resolved and
 * every address checked on each delivery, and the connection goes to the
 * address that was checked, so DNS rebinding cannot reach a private network.
 * Redirects are not followed.
 */
@Injectable()
export class WebhookHttp {
  private readonly resolve: Resolve;

  constructor(@Optional() @Inject(WEBHOOK_RESOLVER) resolve?: Resolve) {
    this.resolve = resolve ?? resolveAll;
  }

  /** FR-08-040: a URL a subscription may use, checked when it is saved. */
  async urlProblem(url: string): Promise<string | null> {
    const problem = webhookUrlProblem(url);
    if (problem) return problem;
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    if (isIP(host)) return null;
    try {
      const addresses = await this.resolve(host);
      if (addresses.length === 0) return 'webhookUrlUnresolvable';
      return addresses.some((a) => isPrivateAddress(a.address)) ? 'webhookUrlPrivate' : null;
    } catch {
      return 'webhookUrlUnresolvable';
    }
  }

  async post(
    url: string,
    headers: Record<string, string>,
    body: string,
    timeoutMs = WEBHOOK_TIMEOUT_MS,
  ): Promise<WebhookResponse> {
    const started = Date.now();
    const done = (status: number | null, error: string | null): WebhookResponse => ({
      status,
      error,
      durationMs: Date.now() - started,
    });
    if (webhookUrlProblem(url)) return done(null, 'privateAddress');

    const lookup: LookupFunction = (host, options, callback) => {
      const literal = isIP(host);
      const pick = (addresses: LookupAddress[]) => {
        if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
          callback(new PrivateAddressError(), '', 4);
          return;
        }
        if (options.all) {
          (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
        } else {
          callback(null, addresses[0].address, addresses[0].family);
        }
      };
      if (literal) {
        pick([{ address: host, family: literal }]);
        return;
      }
      this.resolve(host).then(pick, (error: NodeJS.ErrnoException) => callback(error, '', 4));
    };

    return new Promise<WebhookResponse>((resolve) => {
      const req = request(
        url,
        {
          method: 'POST',
          headers: { ...headers, 'content-length': Buffer.byteLength(body) },
          lookup,
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            // Only the start of the body is kept, for the delivery log.
            if (size < 1024) chunks.push(chunk);
            size += chunk.length;
          });
          res.on('end', () => {
            const status = res.statusCode ?? null;
            const ok = status !== null && status >= 200 && status < 300;
            const text = Buffer.concat(chunks).toString('utf8').slice(0, 300).trim();
            resolve(done(status, ok ? null : text || `http${status ?? ''}`));
          });
          res.on('error', () => resolve(done(res.statusCode ?? null, 'responseError')));
        },
      );
      req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
      req.on('error', (error: NodeJS.ErrnoException) => {
        if (error instanceof PrivateAddressError) resolve(done(null, 'privateAddress'));
        else
          resolve(
            done(null, error.message === 'timeout' ? 'timeout' : (error.code ?? 'networkError')),
          );
      });
      req.end(body);
    });
  }
}
