import { inject, Injectable } from '@angular/core';
import { DATA_ACCESS_CONFIG } from './config';
import { RestError } from './errors';
import { SessionState } from './session-state';

export interface MemberSigningStart {
  /** The member's own link token: the ceremony runs at /firmar/{token}. */
  token: string;
  /** True when the member's login stood in for the email code (FRD-04 "Decisions"). */
  verified: boolean;
}

/**
 * FR-04-004 / FR-03-064: "Firmar" from the app opens the same ceremony with the
 * same checks. The API sets the signer session cookie when the login is enough.
 */
@Injectable({ providedIn: 'root' })
export class MemberSigning {
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly session = inject(SessionState);

  async start(envelopeId: string): Promise<MemberSigningStart> {
    const res = await fetch(
      `${this.config.restUrl}/envelopes/${encodeURIComponent(envelopeId)}/signing-session`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      },
    );
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) this.session.expired(); // AC-01-11
    if (!res.ok) throw new RestError(res.status, json);
    return json as MemberSigningStart;
  }
}
