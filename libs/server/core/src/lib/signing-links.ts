import { createHash, createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ServerEnv } from './config';
import { SERVER_ENV } from './tokens';

export interface SigningLink {
  /** Raw token: goes in the link only, never stored or logged in production. */
  token: string;
  /** What is stored on the recipient (accessTokenHash) and looked up on use. */
  tokenHash: string;
  url: string;
}

/** SHA-256 hex of a raw link token; the only form stored. */
export function hashSigningToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Signer access links (FR-03-041). The token is an HMAC of the recipient id and
 * its token version, so the same link can be rebuilt for reminders without
 * storing it, and bumping tokenVersion (correction, FR-03-053) or clearing the
 * stored hash (void, FR-03-055) revokes every earlier link.
 */
@Injectable()
export class SigningLinks {
  constructor(
    @Inject(SERVER_ENV)
    private readonly env: Pick<ServerEnv, 'SIGNING_TOKEN_SECRET' | 'WEB_ORIGIN'>,
  ) {}

  linkFor(recipientId: string, tokenVersion: number): SigningLink {
    const token = createHmac('sha256', this.env.SIGNING_TOKEN_SECRET)
      .update(`signing-link:${recipientId}:${tokenVersion}`)
      .digest('base64url');
    return {
      token,
      tokenHash: hashSigningToken(token),
      url: `${this.env.WEB_ORIGIN.replace(/\/$/, '')}/firmar/${token}`,
    };
  }
}
