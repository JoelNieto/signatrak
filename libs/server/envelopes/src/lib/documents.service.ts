import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, count, eq, max } from 'drizzle-orm';
import {
  documents,
  envelopes,
  type Database,
  type DocumentRow,
  type Transaction,
} from '@signatrak/server/db';
import {
  DATABASE,
  documentKey,
  pageImageKey,
  RuleViolation,
  StorageService,
  uploadKey,
  type Actor,
} from '@signatrak/server/core';
import { preparePdf, PdfRejected, renderPdfPage, type PreparedPdf } from '@signatrak/server/pdf';
import { isUuid, LIMITS } from '@signatrak/shared/domain';
import { lockEnvelopeFor, touchEnvelope } from './envelope-access';
import { EnvelopesService, UNTITLED_ENVELOPE } from './envelopes.service';

export interface RegisterDocumentInput {
  /** From POST /v1/uploads; the file was PUT to its presigned URL. */
  uploadId: string;
  /** The file name as the sender chose it. */
  name: string;
}

/** Non-blocking notices shown after upload. Keys under `upload.*`. */
export type DocumentWarning = 'hasSignatures';

export interface RegisteredDocument {
  document: DocumentRow;
  warnings: DocumentWarning[];
}

/** i18n key under `upload.*` for each refusal (FRD-03 "Key messages"). */
const REJECTION_REASON = {
  empty: 'corrupt',
  corrupt: 'corrupt',
  notPdf: 'invalidType',
  encrypted: 'encrypted',
  tooLarge: 'tooLarge',
  tooManyPages: 'tooLarge',
} as const;

/**
 * Documents of an envelope: registering an uploaded PDF (FR-03-001..005,
 * FR-03-007) and page images for the editor (FR-03-003).
 */
@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly envelopes: EnvelopesService,
  ) {}

  /**
   * Validates, flattens and measures the uploaded file, stores it under its
   * document key and adds it to the draft. The upload object is removed.
   */
  async register(
    actor: Actor,
    envelopeId: string,
    input: RegisterDocumentInput,
  ): Promise<RegisteredDocument> {
    const name = input.name.trim();
    if (!name) throw new RuleViolation('documentNameRequired');
    if (name.length > LIMITS.maxDocumentNameLength) {
      throw new RuleViolation('documentNameTooLong', { max: LIMITS.maxDocumentNameLength });
    }
    if (!isUuid(input.uploadId)) throw new RuleViolation('uploadNotFound');

    // Fail fast before the expensive part; checked again under lock below.
    await this.db.transaction(async (tx) => {
      await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      await this.assertRoomForDocument(tx, envelopeId);
    });

    const { id, storageKey, prepared, source } = await this.storeUpload(actor, input.uploadId);

    let document: DocumentRow;
    try {
      document = await this.db.transaction(async (tx) => {
        const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
        const position = await this.assertRoomForDocument(tx, envelopeId);
        const [row] = await tx
          .insert(documents)
          .values({
            id,
            organizationId: envelope.organizationId,
            envelopeId,
            name,
            order: position,
            storageKey,
            sizeBytes: prepared.bytes.byteLength,
            pageCount: prepared.pageCount,
            pages: prepared.pages,
            originalHash: prepared.originalSha256,
            contentHash: prepared.contentSha256,
            hasExistingSignatures: prepared.hasExistingSignatures,
            processedAt: new Date(),
          })
          .returning();
        // FR-03-007: the title defaults to the first document's name without extension.
        if (position === 1 && envelope.title === UNTITLED_ENVELOPE) {
          await tx
            .update(envelopes)
            .set({ title: titleFromFileName(name) })
            .where(eq(envelopes.id, envelopeId));
        }
        await touchEnvelope(tx, envelopeId);
        return row;
      });
    } catch (error) {
      await this.deleteQuietly([storageKey]);
      throw error;
    }

    await this.deleteQuietly([source]);
    return {
      document,
      warnings: prepared.hasExistingSignatures ? ['hasSignatures'] : [],
    };
  }

  /**
   * FR-03-002..005: checks, flattens and measures an uploaded PDF and stores it
   * under a new document key. Also used for template documents (FR-05-001).
   * The caller removes `source` once the document row is saved.
   */
  async storeUpload(
    actor: Actor,
    uploadId: string,
  ): Promise<{ id: string; storageKey: string; prepared: PreparedPdf; source: string }> {
    if (!isUuid(uploadId)) throw new RuleViolation('uploadNotFound');
    const source = uploadKey(actor.organizationId, uploadId);
    const uploaded = await this.storage.getObject(source);
    if (!uploaded) throw new RuleViolation('uploadNotFound');

    let prepared: PreparedPdf;
    try {
      prepared = await preparePdf(uploaded);
    } catch (error) {
      if (error instanceof PdfRejected) {
        await this.deleteQuietly([source]);
        throw new RuleViolation(`upload.${REJECTION_REASON[error.problem]}`, {
          problem: error.problem,
          maxMb: LIMITS.maxPdfBytes / 1024 / 1024,
          maxPages: LIMITS.maxPdfPages,
        });
      }
      throw error;
    }

    const id = randomUUID();
    const storageKey = documentKey(actor.organizationId, id);
    await this.storage.putObject(storageKey, prepared.bytes, 'application/pdf');
    return { id, storageKey, prepared, source };
  }

  /** Orphaned objects are harmless (unguessable, tenant-prefixed keys), so failures only log. */
  async deleteQuietly(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    try {
      await this.storage.deleteObjects(keys);
    } catch (error) {
      this.logger.warn(`Could not delete ${keys.join(', ')}: ${String(error)}`);
    }
  }

  /**
   * FR-03-003: a page image for the editor, rendered on first request and
   * cached. Returns a short-lived URL (XR-06). Same visibility as the envelope.
   */
  async pageImageUrl(actor: Actor, documentId: string, page: number): Promise<string> {
    if (!isUuid(documentId)) throw new NotFoundException();
    const [doc] = await this.db
      .select()
      .from(documents)
      .where(and(eq(documents.organizationId, actor.organizationId), eq(documents.id, documentId)));
    if (!doc) throw new NotFoundException();
    await this.envelopes.get(actor, doc.envelopeId); // visibility (FR-03-063, XR-03)
    if (!Number.isInteger(page) || page < 1 || page > (doc.pageCount ?? 0)) {
      throw new NotFoundException();
    }

    const key = pageImageKey(doc.organizationId, doc.id, page);
    if (!(await this.storage.exists(key))) {
      const bytes = await this.storage.getObject(doc.storageKey);
      if (!bytes) throw new NotFoundException();
      const rendered = await renderPdfPage(bytes, page);
      await this.storage.putObject(key, rendered.png, 'image/png');
    }
    return this.storage.presignDownload(key);
  }

  /** Returns the next position, or refuses past 10 documents (BR-03-01). */
  private async assertRoomForDocument(tx: Transaction, envelopeId: string): Promise<number> {
    const [{ total, last }] = await tx
      .select({ total: count(), last: max(documents.order) })
      .from(documents)
      .where(eq(documents.envelopeId, envelopeId));
    if (total >= LIMITS.maxDocumentsPerEnvelope) {
      throw new RuleViolation('tooManyDocuments', { max: LIMITS.maxDocumentsPerEnvelope });
    }
    return (last ?? 0) + 1;
  }
}

/** "Contrato final.v2.PDF" → "Contrato final.v2" */
export function titleFromFileName(name: string): string {
  const title = name.replace(/\.pdf$/i, '').trim();
  return (title || name).slice(0, LIMITS.maxTitleLength);
}
