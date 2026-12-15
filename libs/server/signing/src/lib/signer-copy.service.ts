import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import {
  documents,
  recipients,
  type CompletedArtifactRow,
  type Database,
  type DatabaseExecutor,
} from '@signatrak/server/db';
import { DATABASE, StateConflict, StorageService } from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import {
  completedCopyOpenUntil,
  formatSigningDate,
  formatVerificationCode,
  isCompletedCopyOpen,
} from '@signatrak/shared/domain';
import {
  SignerAccess,
  signerAuditActor,
  type SignerLink,
  type SignerRequest,
} from './signer-access';
import { SigningLinkUnavailable } from './signing-errors';

/** What a recipient can download from the completed copy (FR-06-050 parts). */
export const COPY_PARTS = ['documents', 'certificate'] as const;
export type CopyPart = (typeof COPY_PARTS)[number];

/** The completed copy page (FR-07-031), reached from the completed email. */
export type CompletedCopy =
  /** Everyone signed; sealing (FRD-06) has not finished yet. */
  | { state: 'sealing' }
  /** Past the 30 days: the signer downloads with a new code instead (FR-06-051). */
  | { state: 'closed'; openUntil: string }
  | {
      state: 'ready';
      envelopeTitle: string;
      organizationName: string;
      senderName: string;
      branding: { colour: string | null; logoUrl: string | null };
      /** dd/mm/aaaa in America/Panama (XR-02). */
      sealedOn: string;
      openUntil: string;
      /** BR-06-04, formatted XXXX-XXXX-XXXX for /verificar/{code} (FR-06-055). */
      verificationCode: string;
      documents: { name: string; pageCount: number | null }[];
      /** Who signed and when; names only, as on the certificate (FRD-04 Decisions). */
      signers: { name: string; signedOn: string | null }[];
    };

/** Recipients download "<title> (firmado).pdf" and "<title> (certificado).pdf". */
function copyFileName(title: string, part: CopyPart): string {
  const base = title.replace(/[\\/:*?"<>|]/g, '').trim() || 'documento';
  return part === 'documents' ? `${base} (firmado).pdf` : `${base} (certificado).pdf`;
}

/**
 * FR-07-031: the completed email's link opens the sealed copy without a code
 * for 30 days after sealing, for every recipient of the envelope (signers and
 * Copia). It never reaches anything before completion: until the envelope is
 * Completado the link fails like the signing link would (FR-04-003).
 */
@Injectable()
export class SignerCopyService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly access: SignerAccess,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async copy(request: SignerRequest, now: Date = new Date()): Promise<CompletedCopy> {
    const link = await this.completedLink(this.db, request.token, now);
    const artifact = await this.access.sealedCopy(this.db, link);
    if (!artifact) return { state: 'sealing' };
    const openUntil = formatSigningDate(completedCopyOpenUntil(artifact.sealedAt));
    if (!isCompletedCopyOpen(artifact.sealedAt, now)) return { state: 'closed', openUntil };

    const { envelope } = link;
    const scope = and(
      eq(documents.organizationId, envelope.organizationId),
      eq(documents.envelopeId, envelope.id),
    );
    const docs = await this.db
      .select({ name: documents.name, pageCount: documents.pageCount })
      .from(documents)
      .where(scope)
      .orderBy(asc(documents.order));
    const signers = await this.db
      .select({ name: recipients.name, signedAt: recipients.signedAt })
      .from(recipients)
      .where(
        and(
          eq(recipients.organizationId, envelope.organizationId),
          eq(recipients.envelopeId, envelope.id),
          eq(recipients.type, 'signer'),
        ),
      )
      .orderBy(asc(recipients.routingOrder), asc(recipients.signedAt), asc(recipients.id));
    const { senderName, organizationName, brandColour, logoStorageKey } =
      await this.access.senderAndOrganization(this.db, envelope);

    return {
      state: 'ready',
      envelopeTitle: envelope.title,
      organizationName,
      senderName,
      branding: {
        colour: brandColour,
        logoUrl: logoStorageKey ? await this.storage.presignDownload(logoStorageKey) : null,
      },
      sealedOn: formatSigningDate(artifact.sealedAt),
      openUntil,
      verificationCode: formatVerificationCode(artifact.verificationCode),
      documents: docs,
      signers: signers.map((s) => ({
        name: s.name,
        signedOn: s.signedAt ? formatSigningDate(s.signedAt) : null,
      })),
    };
  }

  /** FR-07-031, FR-06-050: a short-lived URL for one part; writes `document.downloaded`. */
  async downloadUrl(
    request: SignerRequest,
    part: CopyPart,
    now: Date = new Date(),
  ): Promise<string> {
    const { link, artifact } = await this.db.transaction(async (tx) => {
      const link = await this.completedLink(tx, request.token, now);
      const artifact = await this.openArtifact(tx, link, now);
      await this.audit.record(tx, {
        organizationId: link.recipient.organizationId,
        envelopeId: link.envelope.id,
        type: 'document.downloaded',
        actor: signerAuditActor(link.recipient),
        ip: request.ip,
        userAgent: request.userAgent,
        payload: { kind: 'sealed', part, via: 'completedCopyLink' },
      });
      return { link, artifact };
    });
    const key =
      part === 'documents' ? artifact.sealedPdfStorageKey : artifact.certificateStorageKey;
    return this.storage.presignDownload(key, copyFileName(link.envelope.title, part));
  }

  /** The current link of a recipient of a Completado envelope, or the matching link error. */
  private async completedLink(
    exec: DatabaseExecutor,
    token: string,
    now: Date,
  ): Promise<SignerLink> {
    const link = await this.access.find(exec, token);
    if (!link) throw new SigningLinkUnavailable('invalid');
    if (link.tokenVersion !== link.recipient.tokenVersion) {
      throw new SigningLinkUnavailable('replaced');
    }
    if (link.envelope.status !== 'completed') {
      const problem = this.access.problemOf(link, now) ?? 'invalid';
      throw new SigningLinkUnavailable(
        problem,
        await this.access.problemParams(exec, link, problem),
      );
    }
    return link;
  }

  private async openArtifact(
    exec: DatabaseExecutor,
    link: SignerLink,
    now: Date,
  ): Promise<CompletedArtifactRow> {
    const artifact = await this.access.sealedCopy(exec, link);
    if (!artifact) throw new StateConflict('notSealed');
    if (!isCompletedCopyOpen(artifact.sealedAt, now)) throw new StateConflict('copyLinkClosed');
    return artifact;
  }
}
