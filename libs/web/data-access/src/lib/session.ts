import { inject, Injectable } from '@angular/core';
import { ClientError } from 'graphql-request';
import { graphql } from './gql';
import { DATA_ACCESS_CONFIG } from './config';
import { GraphqlClient } from './graphql-client';
import { SessionState } from './session-state';

const MeQuery = graphql(`
  query Me {
    me {
      id
      name
      email
      twoFactorEnabled
      twoFactorRequired
      activeOrganizationId
      organizations {
        id
        name
        role
      }
      notificationPreferences {
        recipientSigned
        envelopeCompleted
        expiringSoon
      }
      smsAvailable
    }
  }
`);

/** `signedOut` and `noOrganization` decide where the shell's guard sends the member. */
export type SessionCheck = 'member' | 'signedOut' | 'noOrganization' | 'error';

@Injectable({ providedIn: 'root' })
export class MemberSession {
  private readonly gql = inject(GraphqlClient);
  private readonly config = inject(DATA_ACCESS_CONFIG);
  private readonly state = inject(SessionState);

  readonly member = this.state.member.asReadonly();

  /** FR-01-012, FR-01-042: who is signed in, and in which organization. */
  async check(): Promise<SessionCheck> {
    if (this.state.member()) return 'member';
    try {
      const { me } = await this.gql.request(MeQuery);
      this.state.member.set(me);
      return 'member';
    } catch (error) {
      if (error instanceof ClientError) {
        const ext = error.response.errors?.[0]?.extensions as
          { code?: string; reason?: string } | undefined;
        if (ext?.code === 'UNAUTHENTICATED') return 'signedOut';
        if (ext?.reason === 'noOrganization') return 'noOrganization';
      }
      return 'error';
    }
  }

  /** FR-02-021: the header and switcher show the new name without a reload. */
  renameOrganization(id: string, name: string): void {
    const m = this.state.member();
    if (!m) return;
    this.state.member.set({
      ...m,
      organizations: m.organizations.map((o) => (o.id === id ? { ...o, name } : o)),
    });
  }

  /** FR-01-015: ends the session on the server. */
  async signOut(): Promise<void> {
    await fetch(`${this.config.restUrl}/auth/sign-out`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }).catch(() => undefined);
    this.state.member.set(null);
  }
}
