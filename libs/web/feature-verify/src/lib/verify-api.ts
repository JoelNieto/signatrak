import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

/*
 * The public verification page talks to the REST API with HttpClient only,
 * like the signer ceremony: no dashboard data layer, no account.
 * Types mirror apps/api-rest/openapi.json ("verify" tag).
 */

/** FR-06-053: what a match shows. Emails come masked (BR-06-06). */
export interface VerificationResult {
  verificationCode: string;
  envelopeTitle: string;
  organizationName: string;
  completedAt: string;
  sealedAt: string;
  finalHash: string;
  documentNames: string[];
  signers: { name: string; email: string }[];
  chainIntact: boolean;
}

/** `noMatch` for 404 (a wrong code looks like a missing one, BR-06-05). */
export type LookupOutcome =
  | { kind: 'match'; result: VerificationResult }
  | { kind: 'noMatch' }
  | { kind: 'rateLimited' }
  | { kind: 'error' };

@Injectable()
export class VerifyApi {
  private readonly http = inject(HttpClient);

  byCode(code: string): Promise<LookupOutcome> {
    return this.lookup(this.http.get<VerificationResult>(`/v1/verify/${encodeURIComponent(code)}`));
  }

  /** FR-06-052: only the hash is sent, never the file. */
  byHash(sha256: string): Promise<LookupOutcome> {
    return this.lookup(this.http.post<VerificationResult>('/v1/verify/hash', { sha256 }));
  }

  private async lookup(request: Observable<VerificationResult>): Promise<LookupOutcome> {
    try {
      return { kind: 'match', result: await firstValueFrom(request) };
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 404) return { kind: 'noMatch' };
        if (error.status === 429) return { kind: 'rateLimited' };
      }
      return { kind: 'error' };
    }
  }
}

/** FR-06-052: SHA-256 of a picked file, computed in the browser. */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
