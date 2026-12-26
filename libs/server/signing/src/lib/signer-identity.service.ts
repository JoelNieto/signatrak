import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import {
  envelopes,
  notifyEnvelopeUpdated,
  recipients,
  signerSessions,
  users,
  verificationCodes,
  type Database,
  type RecipientRow,
  type Transaction,
} from '@signatrak/server/db';
import {
  DATABASE,
  Notifier,
  RuleViolation,
  SERVER_ENV,
  SigningLinks,
  smsAvailable,
  StorageService,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import {
  afterWrongCode,
  codeRequestBlock,
  deriveEnvelopeStatus,
  isLockedOut,
  isUuid,
  LIMITS,
  maskEmail,
  maskPhone,
  normalizeVerificationCode,
  smsCodeBlock,
  type SigningLinkProblem,
  type VerificationMethod,
} from '@signatrak/shared/domain';
import {
  hashSessionSecret,
  SignerAccess,
  signerAuditActor,
  type SignerLink,
  type SignerRequest,
} from './signer-access';

/** What the signer sees before verifying (FR-04-002) or why the link no longer works (FR-04-003). */
export type LinkSummary =
  | {
      state: 'ready';
      senderName: string;
      organizationName: string;
      /** FR-02-030, FR-02-031: the organization's logo and colour for the ceremony header. */
      branding: { colour: string | null; logoUrl: string | null };
      envelopeTitle: string;
      channel: VerificationMethod;
      /** Masked email or phone the code goes to. */
      destination: string;
      /** A session cookie for this link is still active: skip straight to the document. */
      verified: boolean;
      /** BR-04-03: seconds until verification is allowed again, or 0. */
      lockedForSeconds: number;
    }
  | { state: 'unavailable'; problem: SigningLinkProblem; params: Record<string, unknown> };

export interface CodeSent {
  channel: VerificationMethod;
  destination: string;
  /** BR-04-02: when "Reenviar código" becomes available. */
  resendInSeconds: number;
}

export interface SignerSessionStarted {
  /** Goes in the HttpOnly session cookie only; stored as a hash. */
  sessionSecret: string;
}

export interface MemberSigningStart {
  /** The member's own signing link token, to open the ceremony (FR-04-004). */
  token: string;
  /** Set when no code is needed (email verification, decision on FR-04-004); null for SMS. */
  sessionSecret: string | null;
}

type WrongCode = { kind: 'wrong'; remaining: number } | { kind: 'locked' };

const seconds = (ms: number) => Math.ceil(ms / 1000);

/**
 * Who the signer is (FR-04-010..013, BR-04-01..04): one-time codes, the signer
 * session, and the member path (FR-04-004). Every state change and its audit
 * events commit together (XR-05); codes go out only after the commit.
 */
@Injectable()
export class SignerIdentityService {
  private readonly logger = new Logger(SignerIdentityService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVER_ENV)
    private readonly env: Pick<
      ServerEnv,
      'SIGNING_TOKEN_SECRET' | 'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM'
    >,
    private readonly access: SignerAccess,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly links: SigningLinks,
    private readonly storage: StorageService,
  ) {}

  /** GET /v1/signing/{token}: FR-04-002 before verification, FR-04-003 when unavailable (AC-04-01). */
  async summary(request: SignerRequest, now: Date = new Date()): Promise<LinkSummary> {
    return this.db.transaction(async (tx) => {
      const link = await this.access.find(tx, request.token);
      if (!link) return { state: 'unavailable', problem: 'invalid', params: {} };
      const problem = this.access.problemOf(link, now);
      if (problem) {
        return {
          state: 'unavailable',
          problem,
          params: await this.access.problemParams(tx, link, problem),
        };
      }
      const { senderName, organizationName, brandColour, logoStorageKey } =
        await this.access.senderAndOrganization(tx, link.envelope);
      const session = await this.access.activeSession(tx, link, request.sessionSecret, now);
      const locked = link.recipient.verificationLockedUntil;
      return {
        state: 'ready',
        senderName,
        organizationName,
        branding: {
          colour: brandColour,
          // BR-02-09: a short-lived signed URL.
          logoUrl: logoStorageKey ? await this.storage.presignDownload(logoStorageKey) : null,
        },
        envelopeTitle: link.envelope.title,
        channel: this.channelOf(link.recipient),
        destination: destinationOf(link.recipient, this.channelOf(link.recipient)),
        verified: session !== null,
        lockedForSeconds:
          locked && isLockedOut(locked, now) ? seconds(locked.getTime() - now.getTime()) : 0,
      };
    });
  }

  /** FR-04-010, BR-04-01, BR-04-02: a new 6-digit code; earlier ones stop working. */
  async sendCode(request: SignerRequest, now: Date = new Date()): Promise<CodeSent> {
    const result = await this.db.transaction(async (tx) => {
      const link = await this.access.usable(tx, request.token, now, {
        allowSealedCopy: true,
      });
      const { recipient, envelope } = link;
      const recent = await tx
        .select({ createdAt: verificationCodes.createdAt })
        .from(verificationCodes)
        .where(
          and(
            eq(verificationCodes.recipientId, recipient.id),
            eq(verificationCodes.organizationId, recipient.organizationId),
            gt(verificationCodes.createdAt, new Date(now.getTime() - 60 * 60 * 1000)),
          ),
        );
      const block = codeRequestBlock(
        recent.map((r) => r.createdAt),
        recipient.verificationLockedUntil,
        now,
      );
      if (block) {
        throw new RuleViolation(block.reason, {
          retryAfterSeconds: seconds(block.retryAfterMs),
        });
      }
      const channel = this.channelOf(recipient);
      if (channel === 'sms') {
        const smsBlock = await this.smsBlock(tx, recipient, now);
        if (smsBlock) {
          throw new RuleViolation(smsBlock.reason, {
            retryAfterSeconds: seconds(smsBlock.retryAfterMs),
          });
        }
      }

      await tx
        .update(verificationCodes)
        .set({ supersededAt: now })
        .where(
          and(
            eq(verificationCodes.recipientId, recipient.id),
            isNull(verificationCodes.consumedAt),
            isNull(verificationCodes.supersededAt),
          ),
        );
      const code = String(randomInt(0, 10 ** LIMITS.verificationCodeLength)).padStart(
        LIMITS.verificationCodeLength,
        '0',
      );
      const id = randomUUID();
      await tx.insert(verificationCodes).values({
        id,
        organizationId: recipient.organizationId,
        envelopeId: envelope.id,
        recipientId: recipient.id,
        channel,
        codeHash: this.hashCode(id, code),
        expiresAt: new Date(now.getTime() + LIMITS.verificationCodeTtlMs),
        createdAt: now,
      });
      const destination = destinationOf(recipient, channel);
      // BR-04-04: the trail records where it went, never the code.
      await this.audit.record(tx, {
        organizationId: recipient.organizationId,
        envelopeId: envelope.id,
        type: 'recipient.code_sent',
        actor: signerAuditActor(recipient),
        ip: request.ip,
        userAgent: request.userAgent,
        payload: { recipientId: recipient.id, channel, destination },
      });
      await this.notifier.enqueue(tx, [
        {
          kind: 'verification_code',
          envelopeId: envelope.id,
          envelopeTitle: envelope.title,
          channel,
          code,
          to: {
            recipientId: recipient.id,
            name: recipient.name,
            email: recipient.email,
            phone: recipient.phone,
          },
        },
      ]);
      return {
        channel,
        destination,
        resendInSeconds: seconds(LIMITS.verificationCodeResendMs),
      };
    });
    return result;
  }

  /**
   * FR-04-011: the right code starts a session for this recipient and link
   * version. BR-04-03: wrong codes are counted, and the 5th locks verification
   * for 15 minutes (AC-04-03). Failures are committed before the error returns.
   */
  async verify(
    request: SignerRequest,
    input: string,
    now: Date = new Date(),
  ): Promise<SignerSessionStarted> {
    const outcome = await this.db.transaction(async (tx) => {
      const link = await this.access.usable(tx, request.token, now, {
        allowSealedCopy: true,
      });
      const { recipient } = link;
      if (isLockedOut(recipient.verificationLockedUntil, now)) {
        return { kind: 'locked' } as WrongCode;
      }
      const [current] = await tx
        .select()
        .from(verificationCodes)
        .where(
          and(
            eq(verificationCodes.recipientId, recipient.id),
            eq(verificationCodes.organizationId, recipient.organizationId),
            isNull(verificationCodes.consumedAt),
            isNull(verificationCodes.supersededAt),
          ),
        )
        .orderBy(desc(verificationCodes.createdAt))
        .limit(1);
      if (!current || current.expiresAt.getTime() <= now.getTime()) {
        throw new RuleViolation('codeExpired');
      }

      const code = normalizeVerificationCode(input);
      const matches = code !== null && this.codeMatches(current.id, code, current.codeHash);
      if (!matches) {
        return this.recordWrongCode(tx, link, current.id, current.attempts, request, now);
      }

      await tx
        .update(verificationCodes)
        .set({ consumedAt: now })
        .where(eq(verificationCodes.id, current.id));
      return this.startSession(tx, link, 'code', request, now, current.channel);
    });

    if ('sessionSecret' in outcome) return outcome;
    if (outcome.kind === 'locked') throw new RuleViolation('locked');
    throw new RuleViolation('codeInvalid', { n: outcome.remaining });
  }

  /**
   * FR-04-004: a member opens an envelope addressed to them from the app. Login
   * already proves the email, so with email verification no code is needed
   * (decision on FR-04-004); with SMS the member still verifies by code.
   */
  async startAsMember(
    actor: Actor,
    envelopeId: string,
    evidence: Pick<SignerRequest, 'ip' | 'userAgent'>,
    now: Date = new Date(),
  ): Promise<MemberSigningStart> {
    if (actor.kind !== 'member' || !isUuid(envelopeId)) throw new NotFoundException();
    return this.db.transaction(async (tx) => {
      const [user] = await tx
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, actor.userId));
      if (!user) throw new NotFoundException();
      const [recipient] = await tx
        .select()
        .from(recipients)
        .where(
          and(
            eq(recipients.organizationId, actor.organizationId),
            eq(recipients.envelopeId, envelopeId),
            eq(recipients.email, user.email.toLowerCase()),
            eq(recipients.type, 'signer'),
          ),
        );
      if (!recipient) throw new NotFoundException();
      const { token } = this.links.linkFor(recipient.id, recipient.tokenVersion);
      const link = await this.access.usable(tx, token, now);
      if (this.channelOf(link.recipient) === 'sms') return { token, sessionSecret: null };
      const { sessionSecret } = await this.startSession(
        tx,
        link,
        'member',
        { token, ...evidence },
        now,
      );
      return { token, sessionSecret };
    });
  }

  /* ───────────── helpers ───────────── */

  private async recordWrongCode(
    tx: Transaction,
    link: SignerLink,
    codeId: string,
    attempts: number,
    request: SignerRequest,
    now: Date,
  ): Promise<WrongCode> {
    const { recipient, envelope } = link;
    const outcome = afterWrongCode(recipient.verificationFailures, now);
    await tx
      .update(verificationCodes)
      .set({ attempts: attempts + 1 })
      .where(eq(verificationCodes.id, codeId));
    await tx
      .update(recipients)
      .set({
        verificationFailures: outcome.failures,
        ...(outcome.lockedUntil ? { verificationLockedUntil: outcome.lockedUntil } : {}),
      })
      .where(eq(recipients.id, recipient.id));
    const base = {
      organizationId: recipient.organizationId,
      envelopeId: envelope.id,
      actor: signerAuditActor(recipient),
      ip: request.ip,
      userAgent: request.userAgent,
    };
    await this.audit.record(tx, {
      ...base,
      type: 'recipient.code_failed',
      payload: { recipientId: recipient.id, remaining: outcome.remaining },
    });
    if (outcome.lockedUntil) {
      // BR-04-03: audited; the sender is not told.
      await this.audit.record(tx, {
        ...base,
        type: 'recipient.verification_locked',
        payload: { recipientId: recipient.id, until: outcome.lockedUntil.toISOString() },
      });
      return { kind: 'locked' };
    }
    return { kind: 'wrong', remaining: outcome.remaining };
  }

  /**
   * Starts a session; the first one moves the signer from Enviado to Visto and
   * writes `recipient.viewed` once (FR-04-012, AC-04-02).
   */
  private async startSession(
    tx: Transaction,
    link: SignerLink,
    method: 'code' | 'member',
    request: SignerRequest,
    now: Date,
    channel: 'email' | 'sms' | null = null,
  ): Promise<SignerSessionStarted> {
    const { recipient, envelope } = link;
    const sessionSecret = randomBytes(32).toString('base64url');
    await tx.insert(signerSessions).values({
      organizationId: recipient.organizationId,
      envelopeId: envelope.id,
      recipientId: recipient.id,
      tokenVersion: recipient.tokenVersion,
      method,
      channel,
      secretHash: hashSessionSecret(sessionSecret),
      verifiedAt: now,
      lastActivityAt: now,
      ip: request.ip ?? null,
      userAgent: request.userAgent ?? null,
    });
    await tx
      .update(recipients)
      .set({ verificationFailures: 0, verificationLockedUntil: null })
      .where(eq(recipients.id, recipient.id));

    if (recipient.status === 'sent') {
      await tx
        .update(recipients)
        .set({ status: 'viewed', viewedAt: now })
        .where(eq(recipients.id, recipient.id));
      await this.audit.record(tx, {
        organizationId: recipient.organizationId,
        envelopeId: envelope.id,
        type: 'recipient.viewed',
        actor: signerAuditActor(recipient),
        ip: request.ip,
        userAgent: request.userAgent,
        payload: { recipientId: recipient.id, verification: method },
      });
      const people = await tx
        .select({ type: recipients.type, status: recipients.status })
        .from(recipients)
        .where(eq(recipients.envelopeId, envelope.id));
      const status = deriveEnvelopeStatus(envelope.status, people);
      await tx
        .update(envelopes)
        .set({ status, lastActivityAt: now })
        .where(eq(envelopes.id, envelope.id));
      await notifyEnvelopeUpdated(tx, {
        organizationId: envelope.organizationId,
        envelopeId: envelope.id,
      });
    }
    return { sessionSecret };
  }

  /** FR-07-041: without an SMS provider, a signer set to SMS verifies by email. */
  private channelOf(recipient: RecipientRow): 'email' | 'sms' {
    return recipient.verificationMethod === 'sms' && recipient.phone && smsAvailable(this.env)
      ? 'sms'
      : 'email';
  }

  /** BR-07-07: 3 SMS codes per recipient per hour, 50 per organization per day. */
  private async smsBlock(tx: Transaction, recipient: RecipientRow, now: Date) {
    const sent = await tx
      .select({
        recipientId: verificationCodes.recipientId,
        createdAt: verificationCodes.createdAt,
      })
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.organizationId, recipient.organizationId),
          eq(verificationCodes.channel, 'sms'),
          gt(verificationCodes.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)),
        ),
      );
    return smsCodeBlock(
      sent.filter((c) => c.recipientId === recipient.id).map((c) => c.createdAt),
      sent.map((c) => c.createdAt),
      now,
    );
  }

  private hashCode(codeId: string, code: string): string {
    return createHmac('sha256', this.env.SIGNING_TOKEN_SECRET)
      .update(`verification-code:${codeId}:${code}`)
      .digest('hex');
  }

  private codeMatches(codeId: string, code: string, stored: string): boolean {
    const given = Buffer.from(this.hashCode(codeId, code), 'hex');
    const expected = Buffer.from(stored, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}

function destinationOf(recipient: RecipientRow, channel: 'email' | 'sms'): string {
  return channel === 'sms' && recipient.phone
    ? maskPhone(recipient.phone)
    : maskEmail(recipient.email);
}
