import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, desc, eq, inArray, like, lte, or, sql } from 'drizzle-orm';
import {
  adoptedSignatures,
  completedArtifacts,
  consents,
  documents,
  envelopes,
  fields,
  notifyEnvelopeUpdated,
  organizations,
  recipients,
  sealingJobs,
  signerSessions,
  users,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type SealingJobRow,
} from '@signatrak/server/db';
import {
  certificateKey,
  DATABASE,
  documentKey,
  Notifier,
  sealedPdfKey,
  SERVER_ENV,
  signatureImageKey,
  StorageService,
  type EnvelopeNotification,
  type ServerEnv,
} from '@signatrak/server/core';
import { AuditService, verifyChainOf, type AuditActor } from '@signatrak/server/audit';
import {
  flattenFields,
  joinForSealing,
  renderCertificate,
  watermarkTestPdf,
  sealPdf,
  type CertificateData,
  type FlattenField,
} from '@signatrak/server/pdf';
import {
  afterSealFailure,
  formatSenderValue,
  maskEmail,
  maskPhone,
  verificationCodeFrom,
  type SealFailureReason,
  type SenderFieldType,
} from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import { SealKeys } from './seal-keys.provider';

/** The SignaTrak logo file's SVG, provided by the app that bundles it (never retyped). */
export const SEAL_LOGO_SVG = Symbol('SEAL_LOGO_SVG');

/** A job left `running` this long is taken as abandoned (the instance died) and is due again. */
const STALE_RUNNING_MS = 10 * 60_000;

const SYSTEM: AuditActor = { kind: 'system' };

/** A failure that must not be retried (BR-06-01, BR-06-02, BR-06-09). */
export class SealingRefused extends Error {
  constructor(
    readonly reason: Exclude<SealFailureReason, 'transient'>,
    detail: string,
  ) {
    super(`${reason}: ${detail}`);
  }
}

export interface SealingRun {
  sealed: number;
  failed: number;
}

/**
 * FR-06-040..043: turns completed envelopes into a sealed PDF and a
 * certificate. Jobs are claimed with SKIP LOCKED, so several instances can run
 * the scheduler; a sealed envelope is never sealed twice (BR-06-03).
 */
@Injectable()
export class SealingService {
  private readonly logger = new Logger(SealingService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVER_ENV) private readonly env: ServerEnv,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly notifier: Notifier,
    private readonly keys: SealKeys,
    @Inject(SEAL_LOGO_SVG) private readonly logoSvg: string,
  ) {}

  /** Seals every job due now, up to `limit`. */
  async runDue(now: Date = new Date(), limit = 5): Promise<SealingRun> {
    const run: SealingRun = { sealed: 0, failed: 0 };
    for (const job of await this.claim(now, limit)) {
      if (await this.process(job, now)) run.sealed++;
      else run.failed++;
    }
    return run;
  }

  private async claim(now: Date, limit: number): Promise<SealingJobRow[]> {
    const stale = new Date(now.getTime() - STALE_RUNNING_MS);
    return this.db.transaction(async (tx) => {
      const due = await tx
        .select({ id: sealingJobs.id })
        .from(sealingJobs)
        .where(
          or(
            and(eq(sealingJobs.status, 'pending'), lte(sealingJobs.nextAttemptAt, now)),
            and(eq(sealingJobs.status, 'running'), lte(sealingJobs.updatedAt, stale)),
            // BR-09-11: envelopes given up on when a character could not print; now it can.
            and(
              eq(sealingJobs.status, 'failed'),
              like(sealingJobs.lastError, 'WinAnsi cannot encode%'),
            ),
          ),
        )
        .orderBy(asc(sealingJobs.nextAttemptAt))
        .limit(limit)
        .for('update', { skipLocked: true });
      if (due.length === 0) return [];
      return tx
        .update(sealingJobs)
        .set({ status: 'running', attempts: sql`${sealingJobs.attempts} + 1`, updatedAt: now })
        .where(
          inArray(
            sealingJobs.id,
            due.map((d) => d.id),
          ),
        )
        .returning();
    });
  }

  /** One attempt. Returns whether the envelope is sealed afterwards. */
  private async process(job: SealingJobRow, now: Date): Promise<boolean> {
    try {
      await this.seal(job, now);
      return true;
    } catch (error) {
      const reason: SealFailureReason =
        error instanceof SealingRefused ? error.reason : 'transient';
      const outcome = afterSealFailure({
        reason,
        failures: job.attempts,
        createdAt: job.createdAt,
        now,
      });
      const message = error instanceof Error ? error.message : String(error);
      await this.db.transaction(async (tx) => {
        await tx
          .update(sealingJobs)
          .set({
            status: outcome.status,
            nextAttemptAt: outcome.nextAttemptAt ?? now,
            lastError: message.slice(0, 1000),
            updatedAt: now,
          })
          .where(eq(sealingJobs.id, job.id));
        await this.audit.record(tx, {
          organizationId: job.organizationId,
          envelopeId: job.envelopeId,
          type: 'envelope.seal_failed',
          actor: SYSTEM,
          payload: { attempt: job.attempts, reason },
        });
        await notifyEnvelopeUpdated(tx, {
          organizationId: job.organizationId,
          envelopeId: job.envelopeId,
        });
      });
      if (outcome.alert) {
        // Picked up by log-based alerting (operations team), like BR-04-07.
        this.logger.error(
          `[ALERT] sealing-failed envelope=${job.envelopeId} attempt=${job.attempts} reason=${reason} final=${outcome.status === 'failed'} error=${message}`,
        );
      } else {
        this.logger.warn(
          `Sealing envelope ${job.envelopeId} failed (attempt ${job.attempts}): ${message}`,
        );
      }
      return false;
    }
  }

  private async seal(job: SealingJobRow, now: Date): Promise<void> {
    const { organizationId, envelopeId } = job;
    const [envelope] = await this.db
      .select()
      .from(envelopes)
      .where(and(eq(envelopes.organizationId, organizationId), eq(envelopes.id, envelopeId)));
    // BR-06-07: only completed envelopes are sealed.
    if (!envelope || envelope.status !== 'completed') {
      await this.finishJob(job.id, now);
      return;
    }
    // BR-06-03: at most once.
    if (await this.artifactOf(organizationId, envelopeId)) {
      await this.finishJob(job.id, now);
      return;
    }

    // FRD-08 D4: test envelopes get the test seal and the PRUEBA watermark.
    const test = !envelope.livemode;
    const seal = test ? await this.keys.forTestEnvelopes(now) : await this.keys.active(now);
    if (seal.status === 'expired' || seal.status === 'notYetValid') {
      throw new SealingRefused('seal_certificate_expired', seal.status);
    }
    if (seal.status === 'expiringSoon') {
      this.logger.error('[ALERT] seal-certificate-expiring within 30 days (BR-06-09)');
    }

    // BR-06-02: the chain must verify before sealing.
    const trail = await this.audit.list(organizationId, envelopeId);
    const chain = verifyChainOf(trail);
    if (!chain.valid) {
      throw new SealingRefused('audit_chain_broken', `event ${chain.brokenAt}: ${chain.reason}`);
    }

    const docs = await this.db
      .select()
      .from(documents)
      .where(
        and(eq(documents.organizationId, organizationId), eq(documents.envelopeId, envelopeId)),
      )
      .orderBy(asc(documents.order));
    const allFields = await this.db
      .select()
      .from(fields)
      .where(and(eq(fields.organizationId, organizationId), eq(fields.envelopeId, envelopeId)));
    const signatures = await this.db
      .select()
      .from(adoptedSignatures)
      .where(
        and(
          eq(adoptedSignatures.organizationId, organizationId),
          eq(adoptedSignatures.envelopeId, envelopeId),
        ),
      )
      .orderBy(desc(adoptedSignatures.createdAt));
    const images = new Map<string, Uint8Array>();
    for (const s of signatures) {
      const png = await this.storage.getObject(signatureImageKey(organizationId, envelopeId, s.id));
      if (!png) throw new Error(`signature image ${s.id} is missing`);
      images.set(s.id, png);
    }

    // FR-06-010, BR-06-01: every document still matches its hash at send.
    const flattened: { doc: DocumentRow; bytes: Uint8Array; sha256: string }[] = [];
    for (const doc of docs) {
      const bytes = await this.storage.getObject(documentKey(organizationId, doc.id));
      if (!bytes) throw new Error(`document ${doc.id} is missing from storage`);
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (hash !== doc.hashAtSend) {
        throw new SealingRefused('document_changed', `document ${doc.id}`);
      }
      const toDraw = allFields
        .filter((f) => f.documentId === doc.id)
        .map((f): FlattenField | null => {
          const box = { page: f.page, x: f.x, y: f.y, width: f.width, height: f.height };
          if ((f.type === 'signature' || f.type === 'initials') && f.adoptedSignatureId) {
            const png = images.get(f.adoptedSignatureId);
            return png ? { ...box, kind: 'image', png } : null;
          }
          // FR-05-057: sender values as printed: Fecha dd/mm/aaaa, Número with es-PA separators.
          if (f.filledBy === 'sender') {
            return f.value
              ? {
                  ...box,
                  kind: 'text',
                  text: formatSenderValue(
                    { type: f.type as SenderFieldType, decimals: f.decimals },
                    f.value,
                  ),
                  multiline: f.multiline,
                  style: f.style,
                }
              : null;
          }
          if (f.type === 'checkbox')
            return f.value === 'true' ? { ...box, kind: 'check', style: f.style } : null;
          return f.value ? { ...box, kind: 'text', text: f.value, style: f.style } : null;
        })
        .filter((f): f is FlattenField => f !== null);
      let result = await flattenFields(bytes, toDraw);
      if (test) result = await watermarkTestPdf(result.bytes);
      flattened.push({ doc, bytes: result.bytes, sha256: result.sha256 });
    }

    const verificationCode = verificationCodeFrom(randomBytes(8));
    const certificateData = await this.certificateData(envelope, {
      trail,
      documents: flattened.map((f) => ({
        name: f.doc.name,
        pageCount: f.doc.pageCount ?? 0,
        hashAtSend: f.doc.hashAtSend ?? '',
        completedSha256: f.sha256,
      })),
      images,
      signatures,
      verificationCode,
      testSeal: seal.testSeal,
    });
    const rendered = await renderCertificate(certificateData);
    const certificate = test ? await watermarkTestPdf(rendered.bytes) : rendered;
    const joined = await joinForSealing(
      flattened.map((f) => f.bytes),
      certificate.bytes,
      { title: envelope.title, completedAt: envelope.completedAt ?? now },
    );
    const sealed = await sealPdf(joined, seal.signer, {
      name: 'SignaTrak',
      reason: translate('seal.reason'),
      location: 'Panamá',
      signedAt: now,
    });

    const sealedKey = sealedPdfKey(organizationId, envelopeId);
    const certKey = certificateKey(organizationId, envelopeId);
    await this.storage.putObject(sealedKey, sealed.bytes, 'application/pdf');
    await this.storage.putObject(certKey, certificate.bytes, 'application/pdf');

    const outbox: EnvelopeNotification[] = [];
    await this.db.transaction(async (tx) => {
      const [artifact] = await tx
        .insert(completedArtifacts)
        .values({
          organizationId,
          envelopeId,
          sealedPdfStorageKey: sealedKey,
          certificateStorageKey: certKey,
          finalHash: sealed.sha256,
          certificateHash: certificate.sha256,
          verificationCode,
          sealCertificateFingerprint: seal.fingerprint,
          timestampedAt: null,
          sealedAt: now,
        })
        .onConflictDoNothing({ target: completedArtifacts.envelopeId })
        .returning();
      if (!artifact) return false; // another instance sealed it first (BR-06-03)
      for (const f of flattened) {
        await tx
          .update(documents)
          .set({ completedSha256: f.sha256 })
          .where(eq(documents.id, f.doc.id));
      }
      await this.audit.record(tx, {
        organizationId,
        envelopeId,
        type: 'envelope.sealed',
        actor: SYSTEM,
        payload: {
          finalHash: sealed.sha256,
          certificateHash: certificate.sha256,
          verificationCode,
          sealCertificateFingerprint: seal.fingerprint,
          timestamped: false,
        },
      });
      await tx
        .update(sealingJobs)
        .set({ status: 'done', lastError: null, updatedAt: now })
        .where(eq(sealingJobs.id, job.id));
      await notifyEnvelopeUpdated(tx, { organizationId, envelopeId });

      // FR-06-043: the completed copy goes out now, not at envelope.completed (Decisions).
      const base = {
        kind: 'envelope_completed' as const,
        envelopeId,
        envelopeTitle: envelope.title,
      };
      outbox.push({
        ...base,
        to: {
          name: certificateData.envelope.senderName,
          email: certificateData.envelope.senderEmail,
        },
        audience: 'sender',
      });
      const people = await tx
        .select({ name: recipients.name, email: recipients.email, recipientId: recipients.id })
        .from(recipients)
        .where(
          and(eq(recipients.organizationId, organizationId), eq(recipients.envelopeId, envelopeId)),
        );
      for (const p of people) outbox.push({ ...base, to: p, audience: 'recipient' });
      // FR-07-001: queued with the seal, so the completed copy is never lost.
      await this.notifier.enqueue(tx, outbox);
      return true;
    });
  }

  private async finishJob(jobId: string, now: Date): Promise<void> {
    await this.db
      .update(sealingJobs)
      .set({ status: 'done', updatedAt: now })
      .where(eq(sealingJobs.id, jobId));
  }

  private async artifactOf(organizationId: string, envelopeId: string) {
    const [row] = await this.db
      .select({ id: completedArtifacts.id })
      .from(completedArtifacts)
      .where(
        and(
          eq(completedArtifacts.organizationId, organizationId),
          eq(completedArtifacts.envelopeId, envelopeId),
        ),
      );
    return row ?? null;
  }

  /** FR-06-030..033: what the certificate shows, read from the stored evidence. */
  private async certificateData(
    envelope: EnvelopeRow,
    input: {
      trail: Awaited<ReturnType<AuditService['list']>>;
      documents: CertificateData['documents'];
      images: Map<string, Uint8Array>;
      signatures: { id: string; recipientId: string; kind: string }[];
      verificationCode: string;
      testSeal: boolean;
    },
  ): Promise<CertificateData> {
    const { organizationId, id: envelopeId } = envelope;
    const [sender] = await this.db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, envelope.senderId));
    const [organization] = await this.db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, organizationId));
    const people = await this.db
      .select()
      .from(recipients)
      .where(
        and(eq(recipients.organizationId, organizationId), eq(recipients.envelopeId, envelopeId)),
      )
      .orderBy(asc(recipients.routingOrder), asc(recipients.createdAt));
    const signerIds = people.filter((p) => p.type === 'signer').map((p) => p.id);
    const consentRows = signerIds.length
      ? await this.db.select().from(consents).where(inArray(consents.recipientId, signerIds))
      : [];
    const sessions = signerIds.length
      ? await this.db
          .select({ recipientId: signerSessions.recipientId, method: signerSessions.method })
          .from(signerSessions)
          .where(inArray(signerSessions.recipientId, signerIds))
          .orderBy(desc(signerSessions.verifiedAt))
      : [];

    // FR-06-032: the history up to and including envelope.completed.
    const completedAt = input.trail.findIndex((e) => e.type === 'envelope.completed');
    const history = completedAt >= 0 ? input.trail.slice(0, completedAt + 1) : input.trail;
    const signedEvent = (recipientId: string) =>
      history.find(
        (e) =>
          e.type === 'recipient.signed' &&
          (e.payload as { recipientId?: string } | null)?.recipientId === recipientId,
      );

    return {
      envelope: {
        id: envelopeId,
        title: envelope.title,
        senderName: sender?.name ?? '',
        senderEmail: sender?.email ?? '',
        organizationName: organization?.name ?? '',
        sentAt: envelope.sentAt ?? envelope.createdAt,
        completedAt: envelope.completedAt ?? new Date(),
      },
      documents: input.documents,
      signers: people
        .filter((p) => p.type === 'signer')
        .map((p) => {
          const signed = signedEvent(p.id);
          const consent = consentRows.find((c) => c.recipientId === p.id);
          const byMember = sessions.find((s) => s.recipientId === p.id)?.method === 'member';
          const signature =
            input.signatures.find((s) => s.recipientId === p.id && s.kind === 'signature') ??
            input.signatures.find((s) => s.recipientId === p.id);
          const verification = byMember ? 'member' : p.verificationMethod;
          return {
            name: p.name,
            email: p.email,
            verification,
            destination:
              verification === 'sms' && p.phone ? maskPhone(p.phone) : maskEmail(p.email),
            ip: signed?.ip ?? null,
            userAgent: signed?.userAgent ?? null,
            consentVersion: consent?.textVersion ?? null,
            viewedAt: p.viewedAt,
            consentedAt: consent?.acceptedAt ?? null,
            signedAt: p.signedAt ?? signed?.occurredAt ?? envelope.completedAt ?? new Date(),
            signaturePng: signature ? (input.images.get(signature.id) ?? null) : null,
          };
        }),
      copies: people.filter((p) => p.type === 'cc').map((p) => ({ name: p.name, email: p.email })),
      events: history.map((e) => ({
        occurredAt: e.occurredAt,
        type: e.type,
        actor: (e.actor as { name?: string }).name ?? null,
        ip: e.ip,
      })),
      verification: { code: input.verificationCode, url: this.verifyUrl() },
      testSeal: input.testSeal,
      logoSvg: this.logoSvg,
    };
  }

  private verifyUrl(): string {
    return (this.env.VERIFY_URL ?? `${this.env.WEB_ORIGIN.replace(/\/$/, '')}/verificar`).replace(
      /\/$/,
      '',
    );
  }
}
