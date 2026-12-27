import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { zipSync } from 'fflate';
import {
  completedArtifacts,
  envelopes,
  sealingJobs,
  type CompletedArtifactRow,
  type Database,
  type EnvelopeRow,
} from '@signatrak/server/db';
import {
  DATABASE,
  sealedZipKey,
  StateConflict,
  StorageService,
  type Actor,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { formatVerificationCode, isUuid } from '@signatrak/shared/domain';
import { auditActorFor } from './envelope-access';
import { visibleTo } from './envelope-filters';

/** FR-03-058: what a member can download from a sealed envelope. */
export const SEALED_PARTS = ['documents', 'certificate', 'all'] as const;
export type SealedPart = (typeof SEALED_PARTS)[number];

/** FR-06-042: where sealing stands for one envelope. */
export type SealingStatus = 'notApplicable' | 'sealing' | 'sealed' | 'failed';

export interface SealingState {
  status: SealingStatus;
  sealedAt: Date | null;
  /** BR-06-04 display form, once sealed. */
  verificationCode: string | null;
}

export interface DownloadRequestInfo {
  ip?: string | null;
  userAgent?: string | null;
}

/** The envelope's title without what file systems refuse. */
export function baseName(title: string): string {
  return title.replace(/[\\/:*?"<>|]/g, '').trim() || 'sobre';
}

/** File names the browser saves, in Spanish (XR-01). */
function fileName(title: string, part: SealedPart): string {
  const base = baseName(title);
  if (part === 'documents') return `${base} (firmado).pdf`;
  if (part === 'certificate') return `${base} (certificado).pdf`;
  return `${base} (firmado y certificado).zip`;
}

/**
 * FR-06-042, FR-06-050: the sealing state shown to members, and downloads of
 * the sealed PDF, the certificate or both as a ZIP through short-lived signed
 * URLs (XR-06). Every download is audited with its part.
 */
@Injectable()
export class SealedFilesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** FR-06-042 for an envelope the caller already loaded through the visibility rules. */
  async state(
    envelope: Pick<EnvelopeRow, 'id' | 'organizationId' | 'status'>,
  ): Promise<SealingState> {
    if (envelope.status !== 'completed') {
      return { status: 'notApplicable', sealedAt: null, verificationCode: null };
    }
    const artifact = await this.artifactOf(envelope.organizationId, envelope.id);
    if (artifact) {
      return {
        status: 'sealed',
        sealedAt: artifact.sealedAt,
        verificationCode: formatVerificationCode(artifact.verificationCode),
      };
    }
    const [job] = await this.db
      .select({ status: sealingJobs.status })
      .from(sealingJobs)
      .where(
        and(
          eq(sealingJobs.organizationId, envelope.organizationId),
          eq(sealingJobs.envelopeId, envelope.id),
        ),
      );
    return {
      status: job?.status === 'failed' ? 'failed' : 'sealing',
      sealedAt: null,
      verificationCode: null,
    };
  }

  /** FR-06-050: a short-lived URL for one part; refused with `notSealed` until sealing is done. */
  async downloadUrl(
    actor: Actor,
    envelopeId: string,
    part: SealedPart,
    request: DownloadRequestInfo = {},
  ): Promise<string> {
    if (!isUuid(envelopeId) || !SEALED_PARTS.includes(part)) throw new NotFoundException();
    const { envelope, artifact } = await this.db.transaction(async (tx) => {
      const [envelope] = await tx
        .select()
        .from(envelopes)
        .where(and(visibleTo(actor), eq(envelopes.id, envelopeId)));
      if (!envelope) throw new NotFoundException(); // other tenants look like not found (XR-03)
      const artifact = await this.artifactOf(envelope.organizationId, envelope.id);
      if (envelope.status !== 'completed' || !artifact) throw new StateConflict('notSealed');
      await this.audit.record(tx, {
        organizationId: envelope.organizationId,
        envelopeId: envelope.id,
        type: 'document.downloaded',
        actor: auditActorFor(actor),
        ip: request.ip ?? null,
        userAgent: request.userAgent ?? null,
        payload: { kind: 'sealed', part },
      });
      return { envelope, artifact };
    });

    const name = fileName(envelope.title, part);
    if (part === 'documents')
      return this.storage.presignDownload(artifact.sealedPdfStorageKey, name);
    if (part === 'certificate') {
      return this.storage.presignDownload(artifact.certificateStorageKey, name);
    }
    return this.storage.presignDownload(await this.zipOf(envelope, artifact), name);
  }

  /** Builds the ZIP on first request and keeps it beside the sealed files. */
  private async zipOf(envelope: EnvelopeRow, artifact: CompletedArtifactRow): Promise<string> {
    const key = sealedZipKey(envelope.organizationId, envelope.id);
    if (await this.storage.exists(key)) return key;
    const [sealed, certificate] = await Promise.all([
      this.storage.getObject(artifact.sealedPdfStorageKey),
      this.storage.getObject(artifact.certificateStorageKey),
    ]);
    if (!sealed || !certificate) throw new Error(`sealed files of ${envelope.id} are missing`);
    const zip = zipSync(
      {
        [fileName(envelope.title, 'documents')]: sealed,
        [fileName(envelope.title, 'certificate')]: certificate,
      },
      { level: 0, mtime: artifact.sealedAt },
    );
    await this.storage.putObject(key, zip, 'application/zip');
    return key;
  }

  private async artifactOf(
    organizationId: string,
    envelopeId: string,
  ): Promise<CompletedArtifactRow | null> {
    const [row] = await this.db
      .select()
      .from(completedArtifacts)
      .where(
        and(
          eq(completedArtifacts.organizationId, organizationId),
          eq(completedArtifacts.envelopeId, envelopeId),
        ),
      );
    return row ?? null;
  }
}
