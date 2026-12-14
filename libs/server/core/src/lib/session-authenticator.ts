import type { MemberActor } from './actor';

export type RequestHeaders = Record<string, string | string[] | undefined>;

/**
 * FR-01-012: turns a request's session cookie into the member acting. Provided
 * by `@signatrak/server/auth` (Better Auth); core only knows this port so the
 * guard does not depend on the auth library.
 */
export abstract class SessionAuthenticator {
  /**
   * The member for the session's active organization, or null without a valid
   * session. Throws `NoOrganization` when the session is valid but the user
   * belongs to no organization (FR-01-042).
   */
  abstract memberFrom(headers: RequestHeaders): Promise<MemberActor | null>;
}
