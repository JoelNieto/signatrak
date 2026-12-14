import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';

/** What the shell shows about the signed-in member (GraphQL `me`). */
export interface SignedInMember {
  id: string;
  name: string;
  email: string;
  twoFactorEnabled: boolean;
  activeOrganizationId: string;
  organizations: { id: string; name: string; role: string }[];
  /** FR-02-022: the active organization requires two-step verification. */
  twoFactorRequired?: boolean;
  /** FR-07-052: the member emails that are on. */
  notificationPreferences?: {
    recipientSigned: boolean;
    envelopeCompleted: boolean;
    expiringSoon: boolean;
  };
  /** FR-07-041: the editor offers SMS verification only when the server can send SMS. */
  smsAvailable?: boolean;
}

/**
 * The member's session as the app sees it. Kept apart from the API clients so
 * they can report an ended session without depending on each other.
 */
@Injectable({ providedIn: 'root' })
export class SessionState {
  private readonly router = inject(Router);
  readonly member = signal<SignedInMember | null>(null);

  /**
   * AC-01-11: a request came back unauthenticated after the member was signed
   * in (idle limit, ended elsewhere). Send them to sign in and back here after.
   */
  expired(): void {
    if (!this.member()) return;
    this.member.set(null);
    void this.router.navigate(['/iniciar-sesion'], {
      queryParams: { volver: this.router.url, expirada: 1 },
    });
  }
}
