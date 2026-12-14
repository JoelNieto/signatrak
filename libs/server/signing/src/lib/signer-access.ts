import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import {
  completedArtifacts,
  envelopes,
  organizations,
  recipients,
  signerSessions,
  users,
  type Database,
  type CompletedArtifactRow,
  type DatabaseExecutor,
  type EnvelopeRow,
  type RecipientRow,
  type SignerSessionRow,
  type Transaction,
} from '@signatrak/server/db';
import { DATABASE, SigningLinks } from '@signatrak/server/core';
import type { AuditActor } from '@signatrak/server/audit';
import {
  formatSigningDate,
  isSignerSessionActive,
  signingLinkProblem,
  type SigningLinkProblem,
} from '@signatrak/shared/domain';
import { SignerSessionRequired, SigningLinkUnavailable } from './signing-errors';

/** What the transport knows about a signer request. */
export interface SignerRequest {
  /** The raw link token from the URL. */
  token: string;
  /** The session cookie's secret, when present. */
  sessionSecret?: string | null;
  /** Evidence for BR-04-11. */
  ip?: string | null;
  userAgent?: string | null;
}

/** A link resolved to its recipient and envelope; the scope of every signer action. */
export interface SignerLink {
  recipient: RecipientRow;
  envelope: EnvelopeRow;
  tokenVersion: number;
}

export interface VerifiedSigner extends SignerLink {
  session: SignerSessionRow;
}

export function hashSessionSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function signerAuditActor(recipient: RecipientRow): AuditActor {
  return {
    kind: 'signer',
    recipientId: recipient.id,
    name: recipient.name,
    email: recipient.email,
  };
}

/**
 * Resolves signing links and signer sessions. A link token identifies one
 * recipient; every query after that is scoped by that recipient's organization
 * and envelope (XR-03), so nothing outside them is reachable (BR-04-06).
 */
@Injectable()
export class SignerAccess {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly links: SigningLinks,
  ) {}

  /**
   * The link's recipient and envelope, without checking its state. Null for a
   * forged or unknown token. Pass `lock` inside a transaction to row-lock the
   * recipient and envelope, serializing concurrent actions on one signer.
   */
  async find(exec: DatabaseExecutor, token: string, lock = false): Promise<SignerLink | null> {
    const claims = this.links.parse(token);
    if (!claims) return null;
    const query = exec
      .select({ recipient: recipients, envelope: envelopes })
      .from(recipients)
      .innerJoin(
        envelopes,
        and(
          eq(envelopes.id, recipients.envelopeId),
          eq(envelopes.organizationId, recipients.organizationId),
        ),
      )
      .where(eq(recipients.id, claims.recipientId));
    const [row] = lock ? await query.for('update') : await query;
    if (!row) return null;
    return { ...row, tokenVersion: claims.tokenVersion };
  }

  problemOf(link: SignerLink, now: Date = new Date()): SigningLinkProblem | null {
    return signingLinkProblem(
      {
        envelopeStatus: link.envelope.status,
        expiresAt: link.envelope.expiresAt,
        recipientType: link.recipient.type,
        recipientStatus: link.recipient.status,
        currentVersion: link.tokenVersion === link.recipient.tokenVersion,
      },
      now,
    );
  }

  /**
   * FR-04-001, BR-04-05: the link, or the matching unavailable error (FR-04-003).
   * With `allowSealedCopy`, a signer who already signed may still verify and
   * download once the envelope is sealed (FR-04-044, decision on download).
   */
  async usable(
    tx: Transaction,
    token: string,
    now: Date = new Date(),
    opts: { allowSealedCopy?: boolean } = {},
  ): Promise<SignerLink> {
    const link = await this.find(tx, token, true);
    if (!link) throw new SigningLinkUnavailable('invalid');
    const problem = this.problemOf(link, now);
    if (!problem) return link;
    if (problem === 'signed' && opts.allowSealedCopy && (await this.sealedCopy(tx, link))) {
      return link;
    }
    throw new SigningLinkUnavailable(problem, await this.problemParams(tx, link, problem));
  }

  /** The sealed output of the link's envelope, once FRD-06 has produced it. */
  async sealedCopy(exec: DatabaseExecutor, link: SignerLink): Promise<CompletedArtifactRow | null> {
    if (link.envelope.status !== 'completed') return null;
    const [row] = await exec
      .select()
      .from(completedArtifacts)
      .where(
        and(
          eq(completedArtifacts.organizationId, link.envelope.organizationId),
          eq(completedArtifacts.envelopeId, link.envelope.id),
        ),
      );
    return row ?? null;
  }

  /**
   * BR-04-05: a usable link with an active session for this recipient and link
   * version. Counts as activity (FR-04-011): the idle timer restarts.
   */
  async verified(
    tx: Transaction,
    request: SignerRequest,
    now: Date = new Date(),
    opts: { allowSealedCopy?: boolean } = {},
  ): Promise<VerifiedSigner> {
    const link = await this.usable(tx, request.token, now, opts);
    const session = await this.activeSession(tx, link, request.sessionSecret, now);
    if (!session) throw new SignerSessionRequired();
    const [touched] = await tx
      .update(signerSessions)
      .set({ lastActivityAt: now })
      .where(eq(signerSessions.id, session.id))
      .returning();
    return { ...link, session: touched };
  }

  /** The active session matching the cookie, or null. Does not count as activity. */
  async activeSession(
    exec: DatabaseExecutor,
    link: SignerLink,
    secret: string | null | undefined,
    now: Date = new Date(),
  ): Promise<SignerSessionRow | null> {
    if (!secret || secret.length > 200) return null;
    const [session] = await exec
      .select()
      .from(signerSessions)
      .where(
        and(
          eq(signerSessions.secretHash, hashSessionSecret(secret)),
          eq(signerSessions.recipientId, link.recipient.id),
          eq(signerSessions.organizationId, link.recipient.organizationId),
          eq(signerSessions.tokenVersion, link.recipient.tokenVersion),
          isNull(signerSessions.endedAt),
        ),
      );
    return session && isSignerSessionActive(session, now) ? session : null;
  }

  /** Who sent it and from which organization (FR-04-002). */
  async senderAndOrganization(
    exec: DatabaseExecutor,
    envelope: EnvelopeRow,
  ): Promise<{
    senderName: string;
    organizationName: string;
    brandColour: string | null;
    logoStorageKey: string | null;
  }> {
    const [row] = await exec
      .select({
        senderName: users.name,
        organizationName: organizations.name,
        brandColour: organizations.brandColour,
        logoStorageKey: organizations.logoStorageKey,
      })
      .from(envelopes)
      .innerJoin(users, eq(users.id, envelopes.senderId))
      .innerJoin(organizations, eq(organizations.id, envelopes.organizationId))
      .where(eq(envelopes.id, envelope.id));
    return row ?? { senderName: '', organizationName: '', brandColour: null, logoStorageKey: null };
  }

  /** The values the `sign.link.*` messages need (FR-04-003). Never document content. */
  async problemParams(
    exec: DatabaseExecutor,
    link: SignerLink,
    problem: SigningLinkProblem,
  ): Promise<Record<string, unknown>> {
    if (problem === 'signed') {
      // FR-04-003: "Descargar" appears once the envelope is sealed.
      return { sealed: (await this.sealedCopy(exec, link)) !== null };
    }
    if (problem === 'voided' || problem === 'expired') {
      const { senderName } = await this.senderAndOrganization(exec, link.envelope);
      return problem === 'voided'
        ? { remitente: senderName, motivo: link.envelope.voidReason ?? '' }
        : {
            remitente: senderName,
            fecha: link.envelope.expiresAt ? formatSigningDate(link.envelope.expiresAt) : '',
          };
    }
    return {};
  }
}
