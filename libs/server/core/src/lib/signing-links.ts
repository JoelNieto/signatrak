import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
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

/** What a well-formed, authentic link token names. */
export interface SigningTokenClaims {
  recipientId: string;
  tokenVersion: number;
}

function uuidToBase64Url(uuid: string): string {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex').toString('base64url');
}

function base64UrlToUuid(value: string): string | null {
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 16 || bytes.toString('base64url') !== value) return null;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Signer access links (FR-03-041). A token is `<recipient id>.<version>.<mac>`,
 * where the MAC is an HMAC of the recipient id and its token version. The same
 * link can be rebuilt for reminders without storing it; bumping tokenVersion
 * (correction, FR-03-053, void, FR-03-055) revokes every earlier link. Because
 * the id and version are readable once the MAC checks out, an old link can say
 * why it stopped working (FR-04-003) instead of looking unknown.
 */
@Injectable()
export class SigningLinks {
  constructor(
    @Inject(SERVER_ENV)
    private readonly env: Pick<ServerEnv, 'SIGNING_TOKEN_SECRET' | 'WEB_ORIGIN'>,
  ) {}

  linkFor(recipientId: string, tokenVersion: number): SigningLink {
    const token = `${uuidToBase64Url(recipientId)}.${tokenVersion}.${this.mac(recipientId, tokenVersion)}`;
    return {
      token,
      tokenHash: hashSigningToken(token),
      url: `${this.env.WEB_ORIGIN.replace(/\/$/, '')}/firmar/${token}`,
    };
  }

  /** The claims of an authentic token, or null for anything forged or malformed. */
  parse(token: string): SigningTokenClaims | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [idPart, versionPart, macPart] = parts;
    const recipientId = base64UrlToUuid(idPart);
    if (!recipientId || !/^[1-9]\d{0,8}$/.test(versionPart)) return null;
    const tokenVersion = Number(versionPart);
    const expected = Buffer.from(this.mac(recipientId, tokenVersion));
    const given = Buffer.from(macPart);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { recipientId, tokenVersion };
  }

  private mac(recipientId: string, tokenVersion: number): string {
    return createHmac('sha256', this.env.SIGNING_TOKEN_SECRET)
      .update(`signing-link:${recipientId}:${tokenVersion}`)
      .digest('base64url');
  }
}
