import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  documents,
  fields,
  recipients,
  templateDocuments,
  templateFields,
  templateRoles,
  type Database,
} from '@signatrak/server/db';
import { DATABASE, StorageService, type Actor } from '@signatrak/server/core';
import { flattenFields, sampleSignaturePng, type FlattenField } from '@signatrak/server/pdf';
import {
  isUuid,
  previewSample,
  type FieldStyle,
  type PreviewFieldInput,
} from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import { lockEnvelopeFor } from './envelope-access';
import { loadTemplate } from './templates/template-access';

export interface FlatPreview {
  /** What the browser shows: «{documento} (vista previa).pdf». */
  fileName: string;
  bytes: Uint8Array;
}

type PlacedField = PreviewFieldInput & {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  style: FieldStyle | null;
};

/**
 * FR-03-028, BR-03-14: a document of a draft or template flattened as sealing
 * prints it, with a sample in every field, dashed outlines and «Vista previa:
 * sin validez» on each page. Made on request and never stored.
 */
@Injectable()
export class FlatPreviewService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
  ) {}

  /** A draft the actor can edit (lockEnvelopeFor 'edit'); otherwise not found, forbidden or conflict. */
  async envelopeDocument(
    actor: Actor,
    envelopeId: string,
    documentId: string,
    now: Date = new Date(),
  ): Promise<FlatPreview> {
    if (!isUuid(documentId)) throw new NotFoundException();
    const { doc, placed } = await this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, 'edit');
      const [doc] = await tx
        .select()
        .from(documents)
        .where(
          and(
            eq(documents.organizationId, envelope.organizationId),
            eq(documents.envelopeId, envelope.id),
            eq(documents.id, documentId),
          ),
        );
      if (!doc) throw new NotFoundException();
      const rows = await tx
        .select({ field: fields, signerName: recipients.name })
        .from(fields)
        .leftJoin(recipients, eq(recipients.id, fields.recipientId))
        .where(
          and(eq(fields.organizationId, envelope.organizationId), eq(fields.documentId, doc.id)),
        );
      const placed: PlacedField[] = rows.map(({ field: f, signerName }) => ({
        ...f,
        value: f.value,
        signerName,
      }));
      return { doc, placed };
    });
    return this.render(doc.storageKey, doc.name, placed, now);
  }

  /** A template the actor can edit (BR-05-02); otherwise not found or forbidden. */
  async templateDocument(
    actor: Actor,
    templateId: string,
    documentId: string,
    now: Date = new Date(),
  ): Promise<FlatPreview> {
    if (!isUuid(documentId)) throw new NotFoundException();
    const { doc, placed } = await this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      const [doc] = await tx
        .select()
        .from(templateDocuments)
        .where(
          and(
            eq(templateDocuments.organizationId, template.organizationId),
            eq(templateDocuments.templateId, template.id),
            eq(templateDocuments.id, documentId),
          ),
        );
      if (!doc) throw new NotFoundException();
      const rows = await tx
        .select({ field: templateFields, signerName: templateRoles.name })
        .from(templateFields)
        .leftJoin(templateRoles, eq(templateRoles.id, templateFields.roleId))
        .where(
          and(
            eq(templateFields.organizationId, template.organizationId),
            eq(templateFields.documentId, doc.id),
          ),
        );
      const placed: PlacedField[] = rows.map(({ field: f, signerName }) => ({
        ...f,
        value: null,
        signerName,
      }));
      return { doc, placed };
    });
    return this.render(doc.storageKey, doc.name, placed, now);
  }

  private async render(
    storageKey: string,
    name: string,
    placed: PlacedField[],
    now: Date,
  ): Promise<FlatPreview> {
    const bytes = await this.storage.getObject(storageKey);
    if (!bytes) throw new NotFoundException();
    const images = {
      signature: await sampleSignaturePng('signature'),
      initials: await sampleSignaturePng('initials'),
    };
    const toDraw = placed.map((f): FlattenField => {
      const box = { page: f.page, x: f.x, y: f.y, width: f.width, height: f.height };
      const sample = previewSample(f, now);
      if (sample.kind === 'image') return { ...box, kind: 'image', png: images[sample.signature] };
      if (sample.kind === 'check') return { ...box, kind: 'check', style: f.style };
      return {
        ...box,
        kind: 'text',
        text: sample.text,
        multiline: sample.multiline,
        style: f.style,
      };
    });
    const result = await flattenFields(bytes, toDraw, {
      outlines: true,
      mark: translate('editor.flatPreviewMark'),
    });
    const base =
      name
        .replace(/\.pdf$/i, '')
        .replace(/[\\/:*?"<>|]/g, '')
        .trim() || 'documento';
    return { fileName: `${base} (vista previa).pdf`, bytes: result.bytes };
  }
}
