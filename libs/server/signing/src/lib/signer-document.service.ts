import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import {
  adoptedSignatures,
  consents,
  documents,
  fields,
  memberships,
  notifyEnvelopeUpdated,
  recipients,
  users,
  type AdoptedSignatureRow,
  type Database,
  type DocumentRow,
  type FieldRow,
  type SavedSignature,
  type SavedSignatures,
  type Transaction,
} from '@signatrak/server/db';
import {
  DATABASE,
  pageImageKey,
  RuleViolation,
  signatureImageKey,
  StateConflict,
  StorageService,
} from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { checkFieldTexts, renderPdfPage, signatureImageToPng } from '@signatrak/server/pdf';
import {
  listCharacters,
  checkSignatureInput,
  CONSENT_TEXT_VERSION,
  defaultInitials,
  formatSenderValue,
  formatSigningDate,
  isSameName,
  isUuid,
  signerProgress,
  validateFieldValue,
  type FieldStyle,
  type FieldType,
  type SenderFieldType,
  type SignatureInput,
  type SignatureKind,
  type SignatureMethod,
  type SignerProgress,
} from '@signatrak/shared/domain';
import { RememberedSignatures } from './remembered-signatures';
import {
  SignerAccess,
  signerAuditActor,
  type SignerRequest,
  type VerifiedSigner,
} from './signer-access';

export interface SignerFieldView {
  id: string;
  documentId: string;
  type: FieldType;
  page: number;
  /** PDF points from the page's top-left corner (FR-03-025). */
  x: number;
  y: number;
  width: number;
  height: number;
  required: boolean;
  label: string | null;
  placeholder: string | null;
  maxLength: number | null;
  /** FRD-09: how its value looks; null is the default style. */
  style: FieldStyle | null;
  /** Lista: what the signer picks from (FR-04-034). */
  options: string[] | null;
  value: string | null;
  filled: boolean;
  /** Firma and Iniciales: the adopted signature used. */
  adoptedSignatureId: string | null;
}

/**
 * FR-05-056: a value the sender filled, printed on the page. Not a field: the
 * signer cannot select or change it, and it does not count toward progress.
 */
export interface SenderValueView {
  documentId: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  /** As sealing prints it (FR-05-057): dd/mm/aaaa, es-PA separators. */
  text: string;
  multiline: boolean;
  style: FieldStyle | null;
}

/**
 * FR-04-025: a field completed by a signer who has already finished, as it will
 * print (sealing, FR-06). Not a field: it cannot be selected or changed and does
 * not count toward progress.
 */
export interface CompletedFieldView {
  documentId: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** text: Texto, Lista, Nombre, Fecha de firma; check: a ticked Casilla; image: Firma, Iniciales. */
  kind: 'text' | 'check' | 'image';
  text: string | null;
  style: FieldStyle | null;
  /** Short-lived URL of the signature PNG (XR-06). */
  imageUrl: string | null;
  /** Shown as `sign.otherSigner`. */
  signerName: string;
}

export interface AdoptedSignatureView {
  id: string;
  kind: SignatureKind;
  method: SignatureMethod;
  font: string | null;
  typedText: string | null;
  /** Short-lived URL of the PNG (XR-06). */
  imageUrl: string;
}

export interface SavedSignatureView {
  /** Short-lived URL of the PNG (XR-06). */
  imageUrl: string;
}

/** GET /v1/signing/{token}/envelope (FR-04-021..023, BR-04-06). */
export interface SignerEnvelopeView {
  title: string;
  /** The sender's message, shown above the documents (FR-04-021). */
  message: string | null;
  senderName: string;
  organizationName: string;
  signer: { name: string; email: string; defaultInitials: string };
  consented: boolean;
  documents: {
    id: string;
    name: string;
    order: number;
    pages: { width: number; height: number }[];
  }[];
  /** Only this signer's own fields, the ones they can fill (FR-04-022, BR-04-06). */
  fields: SignerFieldView[];
  /** FR-04-025, BR-04-14: what signers who already finished completed; none of anyone else's. */
  completedFields: CompletedFieldView[];
  /** FR-05-056, BR-05-12: every placement of a sender value, for every signer. */
  senderValues: SenderValueView[];
  signatures: { signature: AdoptedSignatureView | null; initials: AdoptedSignatureView | null };
  /** FR-04-033: from the member's profile, or remembered for the email the signer verified. */
  savedSignatures: { signature: SavedSignatureView | null; initials: SavedSignatureView | null };
  /** The signer verified by email, so a signature can be remembered for that email. */
  canRemember: boolean;
  progress: SignerProgress;
  /** What Nombre and Fecha de firma will hold (FR-04-034 preview, BR-04-12). */
  preview: { name: string; dateSigned: string };
}

export interface FieldChange {
  field: SignerFieldView;
  progress: SignerProgress;
}

/** FR-04-025: the signer field types that print. */
const COMPLETED_TYPES: FieldType[] = [
  'signature',
  'initials',
  'name',
  'date_signed',
  'text',
  'checkbox',
  'dropdown',
];

/**
 * Consent, review and filling (FR-04-020..036). Every method needs a verified
 * signer session for a usable link (BR-04-05) and only touches the signer's
 * own recipient row and fields (BR-04-06): anything else is not found (AC-04-13).
 */
@Injectable()
export class SignerDocumentService {
  private readonly logger = new Logger(SignerDocumentService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly access: SignerAccess,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly remembered: RememberedSignatures,
  ) {}

  /** FR-04-020: records consent once per recipient per envelope, with evidence (BR-04-11). */
  async consent(request: SignerRequest, now: Date = new Date()): Promise<{ consented: true }> {
    await this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      const inserted = await tx
        .insert(consents)
        .values({
          organizationId: signer.recipient.organizationId,
          envelopeId: signer.envelope.id,
          recipientId: signer.recipient.id,
          textVersion: CONSENT_TEXT_VERSION,
          acceptedAt: now,
          ip: request.ip ?? null,
          userAgent: request.userAgent ?? null,
        })
        .onConflictDoNothing()
        .returning({ id: consents.id });
      if (inserted.length > 0) {
        await this.audit.record(tx, {
          organizationId: signer.recipient.organizationId,
          envelopeId: signer.envelope.id,
          type: 'recipient.consented',
          actor: signerAuditActor(signer.recipient),
          ip: request.ip,
          userAgent: request.userAgent,
          payload: { recipientId: signer.recipient.id, textVersion: CONSENT_TEXT_VERSION },
        });
      }
    });
    return { consented: true };
  }

  /** FR-04-021..025: message, documents, own fields, finished signers' fields and progress. */
  async envelope(request: SignerRequest, now: Date = new Date()): Promise<SignerEnvelopeView> {
    const { signer, docs, own, sender, completed, adopted, saved, consented, people } =
      await this.db.transaction(async (tx) => {
        const signer = await this.access.verified(tx, request, now);
        const [docs, own, sender, completed, adopted, saved, consent, people] = await Promise.all([
          this.documentsOf(tx, signer),
          this.ownFields(tx, signer),
          this.senderValues(tx, signer),
          this.completedByFinished(tx, signer),
          this.latestSignatures(tx, signer),
          this.savedSignatures(tx, signer),
          tx
            .select({ id: consents.id })
            .from(consents)
            .where(eq(consents.recipientId, signer.recipient.id)),
          this.access.senderAndOrganization(tx, signer.envelope),
        ]);
        return {
          signer,
          docs,
          own,
          sender,
          completed,
          adopted,
          saved,
          consented: consent.length > 0,
          people,
        };
      });
    const order = new Map(docs.map((d) => [d.id, d.order]));
    return {
      title: signer.envelope.title,
      message: signer.envelope.message,
      senderName: people.senderName,
      organizationName: people.organizationName,
      signer: {
        name: signer.recipient.name,
        email: signer.recipient.email,
        defaultInitials: defaultInitials(signer.recipient.name),
      },
      consented,
      documents: docs.map((d) => ({
        id: d.id,
        name: d.name,
        order: d.order,
        pages: d.pages ?? [],
      })),
      fields: own.map(fieldView),
      senderValues: sender.flatMap((f) =>
        f.value === null
          ? []
          : [
              {
                documentId: f.documentId,
                page: f.page,
                x: f.x,
                y: f.y,
                width: f.width,
                height: f.height,
                label: f.label ?? f.key ?? '',
                text: formatSenderValue(
                  { type: f.type as SenderFieldType, decimals: f.decimals },
                  f.value,
                ),
                multiline: f.multiline,
                style: f.style,
              },
            ],
      ),
      completedFields: await this.completedViews(completed),
      signatures: {
        signature: adopted.signature ? await this.signatureView(adopted.signature) : null,
        initials: adopted.initials ? await this.signatureView(adopted.initials) : null,
      },
      savedSignatures: {
        signature: await this.savedView(saved.signature),
        initials: await this.savedView(saved.initials),
      },
      canRemember: this.remembered.mayUse(signer),
      progress: progressOf(own, order),
      preview: { name: signer.recipient.name, dateSigned: formatSigningDate(now) },
    };
  }

  /** FR-04-022: a page image, rendered on first request and cached; short-lived URL (XR-06). */
  async pageImageUrl(
    request: SignerRequest,
    documentId: string,
    page: number,
    now: Date = new Date(),
  ): Promise<string> {
    const doc = await this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      return this.documentOf(tx, signer, documentId);
    });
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

  /** FR-04-024: the original PDF for reading offline; recorded as `document.downloaded`. */
  async originalUrl(
    request: SignerRequest,
    documentId: string,
    now: Date = new Date(),
  ): Promise<string> {
    const doc = await this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      const doc = await this.documentOf(tx, signer, documentId);
      await this.audit.record(tx, {
        organizationId: signer.recipient.organizationId,
        envelopeId: signer.envelope.id,
        type: 'document.downloaded',
        actor: signerAuditActor(signer.recipient),
        ip: request.ip,
        userAgent: request.userAgent,
        payload: { documentId: doc.id, name: doc.name, kind: 'original' },
      });
      return doc;
    });
    const name = /\.pdf$/i.test(doc.name) ? doc.name : `${doc.name}.pdf`;
    return this.storage.presignDownload(doc.storageKey, name);
  }

  /**
   * FR-04-030, FR-04-031, BR-04-08: adopts a signature or initials, drawn, typed
   * or uploaded. Stored as PNG with the envelope. Adopting again replaces it for
   * the fields signed after that; fields already signed keep theirs.
   */
  async adoptSignature(
    request: SignerRequest,
    kind: SignatureKind,
    input: SignatureInput & { remember?: boolean },
    now: Date = new Date(),
  ): Promise<AdoptedSignatureView> {
    const check = checkSignatureInput(input);
    if (check.issue) throw new RuleViolation(check.issue, check.params);

    // Before any upload: a refused session must not leave files behind.
    const signer = await this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      await this.requireConsent(tx, signer);
      return signer;
    });
    let png: Buffer;
    try {
      png = await signatureImageToPng(input.image);
    } catch {
      throw new RuleViolation('signatureInvalidType');
    }
    const made = { kind, method: input.method, font: check.font, typedText: check.typedText };
    const adopted = await this.storeAdopted(request, signer, { ...made, png }, now);
    if (input.remember) {
      // Signing goes on without it: remembering is a convenience for next time.
      await this.remembered
        .remember(signer, made, png)
        .catch((error) => this.logger.warn(`Could not remember a signature: ${String(error)}`));
    }
    return adopted;
  }

  /**
   * FR-04-033: adopts the signature or initials saved in the member's profile
   * (FR-01-051) or remembered for the signer's email. The image is copied to the envelope, so changing or deleting
   * the saved one later never touches what was signed.
   */
  async adoptSaved(
    request: SignerRequest,
    kind: SignatureKind,
    now: Date = new Date(),
  ): Promise<AdoptedSignatureView> {
    const { signer, saved } = await this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      await this.requireConsent(tx, signer);
      return { signer, saved: (await this.savedSignatures(tx, signer))[kind] };
    });
    const png = saved && (await this.storage.getObject(saved.storageKey));
    if (!png) throw new NotFoundException();
    const { method, font, typedText } = saved;
    return this.storeAdopted(request, signer, { kind, method, font, typedText, png }, now);
  }

  /**
   * FR-04-032, FR-04-034, FR-04-035: fills one field, saved immediately.
   * Firma and Iniciales: one tap with the adopted signature, each recorded as
   * `field.signed` (AC-04-05). Texto, Casilla and Lista: the value (BR-04-09).
   * Nombre and Fecha de firma are filled by the system at finish.
   */
  async fillField(
    request: SignerRequest,
    fieldId: string,
    input: { value?: string | null },
    now: Date = new Date(),
  ): Promise<FieldChange> {
    return this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      await this.requireConsent(tx, signer); // FR-04-020, AC-04-04
      const field = await this.ownField(tx, signer, fieldId);

      let updated: FieldRow;
      if (field.type === 'signature' || field.type === 'initials') {
        const kind: SignatureKind = field.type;
        const adopted = (await this.latestSignatures(tx, signer))[kind];
        if (!adopted) throw new RuleViolation('signatureNotAdopted', { kind });
        [updated] = await tx
          .update(fields)
          .set({ adoptedSignatureId: adopted.id, value: null, filledAt: now })
          .where(eq(fields.id, field.id))
          .returning();
        await this.audit.record(tx, {
          organizationId: signer.recipient.organizationId,
          envelopeId: signer.envelope.id,
          type: 'field.signed',
          actor: signerAuditActor(signer.recipient),
          ip: request.ip,
          userAgent: request.userAgent,
          payload: {
            recipientId: signer.recipient.id,
            fieldId: field.id,
            documentId: field.documentId,
            page: field.page,
            kind,
            adoptedSignatureId: adopted.id,
            method: adopted.method,
          },
        });
        await notifyEnvelopeUpdated(tx, {
          organizationId: signer.recipient.organizationId,
          envelopeId: signer.envelope.id,
        });
      } else {
        const value = input.value ?? '';
        const issue = validateFieldValue(field, value);
        if (issue) {
          throw new RuleViolation(issue, { max: field.maxLength ?? undefined });
        }
        // BR-09-10, BR-09-11: only for Texto; a Lista's options and Nombre are not the signer's to shorten.
        if (field.type === 'text') {
          const [check] = await checkFieldTexts([{ ...field, text: value }]);
          if (check.unprintable.length > 0) {
            throw new RuleViolation('textUnprintable', {
              caracteres: listCharacters(check.unprintable),
            });
          }
          if (!check.fits) throw new RuleViolation('textDoesNotFit');
        }
        [updated] = await tx
          .update(fields)
          .set({ value, filledAt: now })
          .where(eq(fields.id, field.id))
          .returning();
      }
      return this.changeResult(tx, signer, updated);
    });
  }

  /** FR-04-036: clears a field the signer filled, until they finish. */
  async clearField(
    request: SignerRequest,
    fieldId: string,
    now: Date = new Date(),
  ): Promise<FieldChange> {
    return this.db.transaction(async (tx) => {
      const signer = await this.access.verified(tx, request, now);
      const field = await this.ownField(tx, signer, fieldId);
      if (field.type === 'name' || field.type === 'date_signed') {
        throw new RuleViolation('fieldNotFillable');
      }
      const [updated] = await tx
        .update(fields)
        .set({ value: null, adoptedSignatureId: null, filledAt: null })
        .where(eq(fields.id, field.id))
        .returning();
      return this.changeResult(tx, signer, updated);
    });
  }

  /** The signer stops having a signature remembered for their email. */
  async forgetSaved(
    request: SignerRequest,
    kind: SignatureKind,
    now: Date = new Date(),
  ): Promise<void> {
    const signer = await this.db.transaction((tx) => this.access.verified(tx, request, now));
    await this.remembered.forget(signer, kind);
  }

  /* ───────────── helpers ───────────── */

  /** Stores the PNG with the envelope and records the adoption (BR-04-08). */
  private async storeAdopted(
    request: SignerRequest,
    signer: VerifiedSigner,
    adopted: Pick<AdoptedSignatureRow, 'kind' | 'method' | 'font' | 'typedText'> & {
      png: Uint8Array;
    },
    now: Date,
  ): Promise<AdoptedSignatureView> {
    const { png, ...values } = adopted;
    const id = randomUUID();
    const key = signatureImageKey(signer.recipient.organizationId, signer.envelope.id, id);
    await this.storage.putObject(key, png, 'image/png');
    try {
      const row = await this.db.transaction(async (tx) => {
        const again = await this.access.verified(tx, request, now);
        const [row] = await tx
          .insert(adoptedSignatures)
          .values({
            ...values,
            id,
            organizationId: again.recipient.organizationId,
            envelopeId: again.envelope.id,
            recipientId: again.recipient.id,
            storageKey: key,
          })
          .returning();
        return row;
      });
      return this.signatureView(row);
    } catch (error) {
      await this.storage.deleteObjects([key]).catch(() => undefined);
      throw error;
    }
  }

  /**
   * FR-04-033: the profile's, only for a session opened from the member's own
   * login. An email code proves the mailbox, not the account: a signer who came
   * by the link gets what they chose to have remembered for that email instead.
   * Either way only under the same name: otherwise the signer makes a new one.
   */
  private async savedSignatures(tx: Transaction, signer: VerifiedSigner): Promise<SavedSignatures> {
    if (signer.session.method !== 'member') return this.remembered.of(tx, signer);
    const [user] = await tx
      .select({ saved: users.savedSignature, name: users.name })
      .from(users)
      .innerJoin(
        memberships,
        and(
          eq(memberships.userId, users.id),
          eq(memberships.organizationId, signer.recipient.organizationId),
        ),
      )
      .where(eq(sql`lower(${users.email})`, signer.recipient.email));
    return user?.saved && isSameName(user.name, signer.recipient.name) ? user.saved : {};
  }

  private async savedView(saved: SavedSignature | undefined): Promise<SavedSignatureView | null> {
    return saved ? { imageUrl: await this.storage.presignDownload(saved.storageKey) } : null;
  }

  private async requireConsent(tx: Transaction, signer: VerifiedSigner): Promise<void> {
    const [row] = await tx
      .select({ id: consents.id })
      .from(consents)
      .where(
        and(
          eq(consents.recipientId, signer.recipient.id),
          eq(consents.organizationId, signer.recipient.organizationId),
        ),
      );
    if (!row) throw new StateConflict('consentRequired');
  }

  private documentsOf(tx: Transaction, signer: VerifiedSigner): Promise<DocumentRow[]> {
    return tx
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, signer.recipient.organizationId),
          eq(documents.envelopeId, signer.envelope.id),
        ),
      )
      .orderBy(asc(documents.order));
  }

  private async documentOf(
    tx: Transaction,
    signer: VerifiedSigner,
    documentId: string,
  ): Promise<DocumentRow> {
    if (!isUuid(documentId)) throw new NotFoundException();
    const [doc] = await tx
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.organizationId, signer.recipient.organizationId),
          eq(documents.envelopeId, signer.envelope.id),
          eq(documents.id, documentId),
        ),
      );
    if (!doc) throw new NotFoundException();
    return doc;
  }

  private ownFields(tx: Transaction, signer: VerifiedSigner): Promise<FieldRow[]> {
    return tx
      .select()
      .from(fields)
      .where(
        and(
          eq(fields.organizationId, signer.recipient.organizationId),
          eq(fields.envelopeId, signer.envelope.id),
          eq(fields.recipientId, signer.recipient.id),
        ),
      );
  }

  /** FR-05-056: the sender's values on this envelope, which every signer sees on the pages. */
  private senderValues(tx: Transaction, signer: VerifiedSigner): Promise<FieldRow[]> {
    return tx
      .select()
      .from(fields)
      .where(
        and(
          eq(fields.organizationId, signer.recipient.organizationId),
          eq(fields.envelopeId, signer.envelope.id),
          eq(fields.filledBy, 'sender'),
          isNotNull(fields.value),
        ),
      )
      .orderBy(asc(fields.page), asc(fields.y), asc(fields.x));
  }

  /**
   * FR-04-025, BR-04-14: the filled fields of the other signers who are Firmado.
   * A signer who has not finished, whatever the routing order, contributes nothing.
   */
  private completedByFinished(
    tx: Transaction,
    signer: VerifiedSigner,
  ): Promise<{ field: FieldRow; signerName: string; storageKey: string | null }[]> {
    return tx
      .select({
        field: fields,
        signerName: recipients.name,
        storageKey: adoptedSignatures.storageKey,
      })
      .from(fields)
      .innerJoin(
        recipients,
        and(
          eq(recipients.id, fields.recipientId),
          eq(recipients.organizationId, fields.organizationId),
        ),
      )
      .leftJoin(
        adoptedSignatures,
        and(
          eq(adoptedSignatures.id, fields.adoptedSignatureId),
          eq(adoptedSignatures.organizationId, fields.organizationId),
        ),
      )
      .where(
        and(
          eq(fields.organizationId, signer.recipient.organizationId),
          eq(fields.envelopeId, signer.envelope.id),
          eq(fields.filledBy, 'signer'),
          ne(fields.recipientId, signer.recipient.id),
          eq(recipients.status, 'signed'),
          inArray(fields.type, COMPLETED_TYPES),
        ),
      )
      .orderBy(asc(fields.page), asc(fields.y), asc(fields.x));
  }

  /** FR-04-025: each completed field as sealing will print it (sealing.service). */
  private async completedViews(
    rows: { field: FieldRow; signerName: string; storageKey: string | null }[],
  ): Promise<CompletedFieldView[]> {
    const views: CompletedFieldView[] = [];
    for (const { field: f, signerName, storageKey } of rows) {
      const box = {
        documentId: f.documentId,
        page: f.page,
        x: f.x,
        y: f.y,
        width: f.width,
        height: f.height,
        style: f.style,
        signerName,
      };
      if (f.type === 'signature' || f.type === 'initials') {
        if (storageKey) {
          const imageUrl = await this.storage.presignDownload(storageKey);
          views.push({ ...box, kind: 'image', text: null, imageUrl });
        }
      } else if (f.type === 'checkbox') {
        if (f.value === 'true') views.push({ ...box, kind: 'check', text: null, imageUrl: null });
      } else if (f.value) {
        views.push({ ...box, kind: 'text', text: f.value, imageUrl: null });
      }
    }
    return views;
  }

  /** BR-04-06, AC-04-13: another signer's field is not found, and nothing about it is returned. */
  private async ownField(tx: Transaction, signer: VerifiedSigner, id: string): Promise<FieldRow> {
    if (!isUuid(id)) throw new NotFoundException();
    const [row] = await tx
      .select()
      .from(fields)
      .where(
        and(
          eq(fields.organizationId, signer.recipient.organizationId),
          eq(fields.envelopeId, signer.envelope.id),
          eq(fields.recipientId, signer.recipient.id),
          eq(fields.id, id),
        ),
      )
      .for('update');
    if (!row) throw new NotFoundException();
    return row;
  }

  private async latestSignatures(
    tx: Transaction,
    signer: VerifiedSigner,
  ): Promise<Record<SignatureKind, AdoptedSignatureRow | null>> {
    const rows = await tx
      .select()
      .from(adoptedSignatures)
      .where(
        and(
          eq(adoptedSignatures.organizationId, signer.recipient.organizationId),
          eq(adoptedSignatures.recipientId, signer.recipient.id),
        ),
      )
      .orderBy(desc(adoptedSignatures.createdAt));
    return {
      signature: rows.find((r) => r.kind === 'signature') ?? null,
      initials: rows.find((r) => r.kind === 'initials') ?? null,
    };
  }

  private async changeResult(
    tx: Transaction,
    signer: VerifiedSigner,
    updated: FieldRow,
  ): Promise<FieldChange> {
    const [own, docs] = await Promise.all([
      this.ownFields(tx, signer),
      this.documentsOf(tx, signer),
    ]);
    return {
      field: fieldView(updated),
      progress: progressOf(own, new Map(docs.map((d) => [d.id, d.order]))),
    };
  }

  private async signatureView(row: AdoptedSignatureRow): Promise<AdoptedSignatureView> {
    return {
      id: row.id,
      kind: row.kind,
      method: row.method,
      font: row.font,
      typedText: row.typedText,
      imageUrl: await this.storage.presignDownload(row.storageKey),
    };
  }
}

function fieldView(f: FieldRow): SignerFieldView {
  return {
    id: f.id,
    documentId: f.documentId,
    type: f.type,
    page: f.page,
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    required: f.required,
    label: f.label,
    placeholder: f.placeholder,
    maxLength: f.maxLength,
    style: f.style,
    options: f.options,
    value: f.value,
    filled: f.filledAt !== null,
    adoptedSignatureId: f.adoptedSignatureId,
  };
}

function progressOf(own: readonly FieldRow[], order: Map<string, number>): SignerProgress {
  return signerProgress(
    own.map((f) => ({
      id: f.id,
      type: f.type,
      required: f.required,
      documentOrder: order.get(f.documentId) ?? 0,
      page: f.page,
      x: f.x,
      y: f.y,
      maxLength: f.maxLength,
      value: f.value,
      filledAt: f.filledAt,
    })),
  );
}
