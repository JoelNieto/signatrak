import { randomUUID } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, max, ne, sql, type SQL } from 'drizzle-orm';
import {
  documents,
  fields,
  recipients,
  templateDocuments,
  templateFields,
  templateRoles,
  templates,
  type Database,
  type TemplateDocumentRow,
  type TemplateRoleRow,
  type TemplateRow,
  type TemplateSenderFieldRow,
  type TemplateSignerFieldRow,
  type Transaction,
  senderFieldsOf,
  signerFieldsOf,
  templateSenderFieldsOf,
  templateSignerFieldsOf,
  users,
} from '@signatrak/server/db';
import {
  DATABASE,
  documentKey,
  pageImageKey,
  RuleViolation,
  SERVER_ENV,
  smsAvailable,
  StateConflict,
  StorageService,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import { renderPdfPage } from '@signatrak/server/pdf';
import {
  decodeCursor,
  encodeCursor,
  isUuid,
  LIMITS,
  nextSignerColour,
  normalizeEmail,
  normalizePhone,
  roleKeyFor,
  roleNamesForRecipients,
  templateGaps,
  normalizeDropdownOptions,
  validateFieldPlacement,
  type FieldStyle,
  type FieldType,
  type RecipientType,
  type VerificationMethod,
} from '@signatrak/shared/domain';
import { DocumentsService } from '../documents.service';
import { lockEnvelopeFor } from '../envelope-access';
import {
  assertSignerFieldType,
  checkedStyle,
  inRequestOrder,
  placementValues,
  planSenderFields,
  settingsColumns,
  type SenderFieldInput,
} from '../sender-fields';
import {
  canEditTemplate,
  loadTemplate,
  recordTemplateEvent,
  templateVisibleTo,
  touchTemplate,
} from './template-access';
import { newestFirst, olderThan } from '../list-cursor';

export interface TemplateSettingsInput {
  name?: string;
  description?: string | null;
  /** FR-05-021: empty means the envelope default "Por favor firme: {título}". */
  subject?: string | null;
  message?: string | null;
  /** FR-05-022: null means "use the organization default" (BR-05-06). */
  expiryDays?: number | null;
  reminderEnabled?: boolean | null;
  reminderIntervalDays?: number | null;
  routingEnabled?: boolean;
}

export interface TemplateRoleInput {
  name: string;
  type: RecipientType;
  routingOrder?: number;
  verificationMethod?: VerificationMethod;
  /** FR-05-011 */
  fixedName?: string | null;
  fixedEmail?: string | null;
  fixedPhone?: string | null;
}

export interface TemplateFieldInput {
  id?: string;
  documentId: string;
  roleId: string;
  type: FieldType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  required?: boolean;
  label?: string | null;
  placeholder?: string | null;
  maxLength?: number | null;
  /** FRD-09; null or absent: the default style. */
  style?: Partial<FieldStyle> | null;
  /** Lista: 2 to 20 options (FR-03-023). */
  options?: string[] | null;
}

export interface TemplateSummary {
  template: TemplateRow;
  documentCount: number;
  roles: Pick<TemplateRoleRow, 'id' | 'key' | 'name' | 'type'>[];
  /** FR-05-004: what is missing before it can be used; empty = usable. */
  gaps: ('noDocument' | 'noSignerRole')[];
  canEdit: boolean;
  /** FR-05-040 */
  ownerName: string;
}

export interface TemplateDetail extends TemplateSummary {
  documents: TemplateDocumentRow[];
  roles: TemplateRoleRow[];
  /** Fields a role fills (FR-05-020). */
  fields: TemplateSignerFieldRow[];
  /** FR-05-050: fields the sender fills when using the template. */
  senderFields: TemplateSenderFieldRow[];
}

export interface TemplateFilter {
  /** FR-05-040: "Mis plantillas" or "Compartidas". */
  scope?: 'mine' | 'shared';
  search?: string;
}

const blankToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

/** FRD-05: building and managing templates. Using one is TemplateUseService. */
@Injectable()
export class TemplatesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly documents: DocumentsService,
    @Inject(SERVER_ENV)
    private readonly env: Pick<
      ServerEnv,
      'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM'
    >,
  ) {}

  /* ───────────── Reading (FR-05-040) ───────────── */

  async list(actor: Actor, filter: TemplateFilter = {}): Promise<TemplateSummary[]> {
    const conditions = [templateVisibleTo(actor)];
    if (filter.scope === 'mine' && actor.kind === 'member') {
      conditions.push(eq(templates.ownerId, actor.userId));
    }
    if (filter.scope === 'shared') conditions.push(eq(templates.shared, true));
    const search = filter.search?.trim();
    if (search) {
      conditions.push(ilike(templates.name, `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    }
    const rows = await this.db
      .select()
      .from(templates)
      .where(and(...conditions))
      .orderBy(desc(templates.updatedAt))
      .limit(LIMITS.maxTemplatesPerOrganization);
    return this.summaries(actor, rows);
  }

  /**
   * FRD-08 `GET /v1/templates`: newest first by creation time then id, with an
   * opaque cursor (FR-08-061). API keys see shared templates only (D6).
   */
  async listPage(
    actor: Actor,
    filter: { search?: string },
    limit: number,
    cursor?: string | null,
  ): Promise<{ items: TemplateSummary[]; nextCursor: string | null }> {
    const conditions: SQL[] = [templateVisibleTo(actor)];
    const search = filter.search?.trim();
    if (search) {
      conditions.push(ilike(templates.name, `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`));
    }
    if (cursor) {
      const at = decodeCursor(cursor);
      if (!at) throw new RuleViolation('cursorInvalid');
      conditions.push(olderThan(templates.createdAt, templates.id, at));
    }
    const rows = await this.db
      .select()
      .from(templates)
      .where(and(...conditions))
      .orderBy(...newestFirst(templates.createdAt, templates.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: await this.summaries(actor, page),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor({ createdAt: last.createdAt, id: last.id })
          : null,
    };
  }

  async get(actor: Actor, templateId: string): Promise<TemplateDetail> {
    const template = await loadTemplate(this.db, actor, templateId, false);
    const [docs, roles, fieldRows, owners] = await Promise.all([
      this.documentsOf(this.db, template.id),
      this.rolesOf(this.db, template.id),
      this.db
        .select()
        .from(templateFields)
        .where(eq(templateFields.templateId, template.id))
        .orderBy(asc(templateFields.createdAt)),
      this.ownerNames([template.ownerId]),
    ]);
    return {
      ownerName: owners.get(template.ownerId) ?? '',
      template,
      documentCount: docs.length,
      documents: docs,
      roles,
      fields: templateSignerFieldsOf(fieldRows),
      senderFields: templateSenderFieldsOf(fieldRows),
      gaps: templateGaps({ documentCount: docs.length, roles }),
      canEdit: canEditTemplate(actor, template),
    };
  }

  /** FR-03-003 for template documents: a page image for the template editor. */
  async pageImageUrl(actor: Actor, documentId: string, page: number): Promise<string> {
    if (!isUuid(documentId)) throw new NotFoundException();
    const [doc] = await this.db
      .select()
      .from(templateDocuments)
      .where(
        and(
          eq(templateDocuments.organizationId, actor.organizationId),
          eq(templateDocuments.id, documentId),
        ),
      );
    if (!doc) throw new NotFoundException();
    await loadTemplate(this.db, actor, doc.templateId, false);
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

  /* ───────────── Creating and settings (FR-05-001..004, FR-05-021..022) ───────────── */

  async create(
    actor: Actor,
    input: { name: string; description?: string | null },
  ): Promise<TemplateRow> {
    if (actor.kind !== 'member') throw new NotFoundException();
    const name = cleanName(input.name);
    const description = cleanDescription(input.description);
    return this.db.transaction(async (tx) => {
      await this.assertRoomForTemplate(tx, actor.organizationId);
      await this.assertNameFree(tx, actor, name, null);
      const [row] = await tx
        .insert(templates)
        .values({ organizationId: actor.organizationId, ownerId: actor.userId, name, description })
        .returning();
      await recordTemplateEvent(tx, actor, row, 'template.created', { source: 'upload' });
      return row;
    });
  }

  async update(actor: Actor, templateId: string, input: TemplateSettingsInput) {
    const patch: Partial<TemplateRow> = {};
    if (input.name !== undefined) patch.name = cleanName(input.name);
    if (input.description !== undefined) patch.description = cleanDescription(input.description);
    if (input.subject !== undefined) {
      const subject = blankToNull(input.subject);
      if (subject && subject.length > LIMITS.maxSubjectLength) {
        throw new RuleViolation('subjectTooLong', { max: LIMITS.maxSubjectLength });
      }
      patch.defaultSubject = subject;
    }
    if (input.message !== undefined) {
      const message = blankToNull(input.message);
      if (message && message.length > LIMITS.maxMessageLength) {
        throw new RuleViolation('messageTooLong', { max: LIMITS.maxMessageLength });
      }
      patch.defaultMessage = message;
    }
    // BR-05-06: the envelope ranges; null keeps the organization default.
    if (input.expiryDays !== undefined) {
      if (
        input.expiryDays !== null &&
        !inRange(input.expiryDays, LIMITS.minExpiryDays, LIMITS.maxExpiryDays)
      ) {
        throw new RuleViolation('invalidExpiry', {
          min: LIMITS.minExpiryDays,
          max: LIMITS.maxExpiryDays,
        });
      }
      patch.expiryDays = input.expiryDays;
    }
    if (input.reminderEnabled !== undefined) patch.reminderEnabled = input.reminderEnabled;
    if (input.reminderIntervalDays !== undefined) {
      if (
        input.reminderIntervalDays !== null &&
        !inRange(
          input.reminderIntervalDays,
          LIMITS.minReminderIntervalDays,
          LIMITS.maxReminderIntervalDays,
        )
      ) {
        throw new RuleViolation('invalidReminderInterval', {
          min: LIMITS.minReminderIntervalDays,
          max: LIMITS.maxReminderIntervalDays,
        });
      }
      patch.reminderIntervalDays = input.reminderIntervalDays;
    }
    if (input.routingEnabled !== undefined) patch.routingEnabled = input.routingEnabled;

    return this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      if (patch.name && patch.name.toLowerCase() !== template.name.toLowerCase()) {
        await this.assertNameFree(tx, actor, patch.name, template.id, template.shared);
      }
      if (Object.keys(patch).length === 0) return template;
      // As FR-03-013 on envelopes: turning routing on numbers roles that all share one order.
      if (patch.routingEnabled && !template.routingEnabled) {
        const roles = await this.rolesOf(tx, template.id);
        if (new Set(roles.map((r) => r.routingOrder)).size <= 1) {
          for (const [i, r] of roles.entries()) {
            await tx
              .update(templateRoles)
              .set({ routingOrder: i + 1 })
              .where(eq(templateRoles.id, r.id));
          }
        }
      }
      const [row] = await tx
        .update(templates)
        .set({ ...patch, updatedAt: sql`now()` })
        .where(eq(templates.id, template.id))
        .returning();
      await recordTemplateEvent(tx, actor, row, 'template.updated', {
        changed: Object.keys(patch),
      });
      return row;
    });
  }

  /* ───────────── Documents (FR-05-001) ───────────── */

  async addDocument(
    actor: Actor,
    templateId: string,
    input: { uploadId: string; name: string },
  ): Promise<TemplateDocumentRow> {
    const name = input.name.trim();
    if (!name) throw new RuleViolation('documentNameRequired');
    if (name.length > LIMITS.maxDocumentNameLength) {
      throw new RuleViolation('documentNameTooLong', { max: LIMITS.maxDocumentNameLength });
    }
    await this.db.transaction(async (tx) => {
      await loadTemplate(tx, actor, templateId, true);
      await this.assertRoomForDocument(tx, templateId);
    });
    const { id, storageKey, prepared, source } = await this.documents.storeUpload(
      actor,
      input.uploadId,
    );
    try {
      const doc = await this.db.transaction(async (tx) => {
        const template = await loadTemplate(tx, actor, templateId, true);
        const position = await this.assertRoomForDocument(tx, templateId);
        const [row] = await tx
          .insert(templateDocuments)
          .values({
            id,
            organizationId: template.organizationId,
            templateId,
            name,
            order: position,
            storageKey,
            sizeBytes: prepared.bytes.byteLength,
            pageCount: prepared.pageCount,
            pages: prepared.pages,
            originalHash: prepared.originalSha256,
            contentHash: prepared.contentSha256,
            hasExistingSignatures: prepared.hasExistingSignatures,
          })
          .returning();
        await this.changed(tx, actor, template, 'documents');
        return row;
      });
      await this.documents.deleteQuietly([source]);
      return doc;
    } catch (error) {
      await this.documents.deleteQuietly([storageKey]);
      throw error;
    }
  }

  async renameDocument(actor: Actor, documentId: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed) throw new RuleViolation('documentNameRequired');
    if (trimmed.length > LIMITS.maxDocumentNameLength) {
      throw new RuleViolation('documentNameTooLong', { max: LIMITS.maxDocumentNameLength });
    }
    return this.db.transaction(async (tx) => {
      const doc = await this.documentInTenant(tx, actor, documentId);
      const template = await loadTemplate(tx, actor, doc.templateId, true);
      const [row] = await tx
        .update(templateDocuments)
        .set({ name: trimmed, updatedAt: sql`now()` })
        .where(eq(templateDocuments.id, documentId))
        .returning();
      await this.changed(tx, actor, template, 'documents');
      return row;
    });
  }

  /** Removing a document removes its fields (FK cascade), as on envelopes (FR-03-006). */
  async removeDocument(actor: Actor, documentId: string): Promise<TemplateRow> {
    const { template, storageKey } = await this.db.transaction(async (tx) => {
      const doc = await this.documentInTenant(tx, actor, documentId);
      const found = await loadTemplate(tx, actor, doc.templateId, true);
      await tx.delete(templateDocuments).where(eq(templateDocuments.id, documentId));
      const rest = await this.documentsOf(tx, doc.templateId);
      for (const [i, d] of rest.entries()) {
        if (d.order !== i + 1) {
          await tx
            .update(templateDocuments)
            .set({ order: i + 1 })
            .where(eq(templateDocuments.id, d.id));
        }
      }
      return {
        template: await this.changed(tx, actor, found, 'documents'),
        storageKey: doc.storageKey,
      };
    });
    await this.documents.deleteQuietly([storageKey]);
    return template;
  }

  async reorderDocuments(actor: Actor, templateId: string, documentIds: readonly string[]) {
    return this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      const current = await this.documentsOf(tx, templateId);
      const same =
        documentIds.length === current.length &&
        new Set(documentIds).size === documentIds.length &&
        current.every((d) => documentIds.includes(d.id));
      if (!same) throw new RuleViolation('documentOrderMismatch');
      for (const [i, id] of documentIds.entries()) {
        await tx
          .update(templateDocuments)
          .set({ order: i + 1 })
          .where(eq(templateDocuments.id, id));
      }
      await this.changed(tx, actor, template, 'documents');
      return this.documentsOf(tx, templateId);
    });
  }

  /* ───────────── Roles (FR-05-010..013) ───────────── */

  async addRole(
    actor: Actor,
    templateId: string,
    input: TemplateRoleInput,
  ): Promise<TemplateRoleRow> {
    const clean = this.cleanRole(input);
    return this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      const existing = await this.rolesOf(tx, templateId);
      if (existing.length >= LIMITS.maxRecipientsPerEnvelope) {
        throw new RuleViolation('tooManyRoles', { max: LIMITS.maxRecipientsPerEnvelope });
      }
      assertRoleNameFree(clean.name, existing);
      const routingOrder =
        clean.routingOrder ??
        (template.routingEnabled ? Math.max(0, ...existing.map((r) => r.routingOrder)) + 1 : 1);
      const [row] = await tx
        .insert(templateRoles)
        .values({
          organizationId: template.organizationId,
          templateId,
          key: roleKeyFor(
            clean.name,
            existing.map((r) => r.key),
          ),
          ...clean,
          routingOrder,
          colour: clean.type === 'signer' ? nextSignerColour(existing.map((r) => r.colour)) : null,
        })
        .returning();
      await this.changed(tx, actor, template, 'roles');
      return row;
    });
  }

  /** Renaming keeps the key (BR-05-08). Turning a role into Copia removes its fields (FR-03-015). */
  async updateRole(
    actor: Actor,
    roleId: string,
    patch: Partial<TemplateRoleInput>,
  ): Promise<TemplateRoleRow> {
    return this.db.transaction(async (tx) => {
      const current = await this.roleInTenant(tx, actor, roleId);
      const template = await loadTemplate(tx, actor, current.templateId, true);
      const clean = this.cleanRole({
        name: patch.name ?? current.name,
        type: patch.type ?? current.type,
        routingOrder: patch.routingOrder ?? current.routingOrder,
        verificationMethod: patch.verificationMethod ?? current.verificationMethod,
        fixedName: patch.fixedName !== undefined ? patch.fixedName : current.fixedName,
        fixedEmail: patch.fixedEmail !== undefined ? patch.fixedEmail : current.fixedEmail,
        fixedPhone: patch.fixedPhone !== undefined ? patch.fixedPhone : current.fixedPhone,
        // An SMS role saved earlier stays valid; only a new choice needs the provider.
        smsAlreadyChosen: current.verificationMethod === 'sms',
      });
      const others = (await this.rolesOf(tx, current.templateId)).filter((r) => r.id !== roleId);
      assertRoleNameFree(clean.name, others);
      const colour =
        clean.type === 'signer'
          ? (current.colour ?? nextSignerColour(others.map((r) => r.colour)))
          : null;
      const [row] = await tx
        .update(templateRoles)
        .set({ ...clean, colour, updatedAt: sql`now()` })
        .where(eq(templateRoles.id, roleId))
        .returning();
      if (clean.type === 'cc') {
        await tx.delete(templateFields).where(eq(templateFields.roleId, roleId));
      }
      await this.changed(tx, actor, template, 'roles');
      return row;
    });
  }

  /** Its fields go with it (FK cascade); its key is free again (BR-05-08). */
  async removeRole(actor: Actor, roleId: string): Promise<TemplateRow> {
    return this.db.transaction(async (tx) => {
      const role = await this.roleInTenant(tx, actor, roleId);
      const template = await loadTemplate(tx, actor, role.templateId, true);
      await tx.delete(templateRoles).where(eq(templateRoles.id, roleId));
      return this.changed(tx, actor, template, 'roles');
    });
  }

  /* ───────────── Fields (FR-05-020) ───────────── */

  async upsertFields(
    actor: Actor,
    templateId: string,
    input: readonly TemplateFieldInput[],
  ): Promise<TemplateSignerFieldRow[]> {
    if (input.length > LIMITS.maxFieldsPerRequest) {
      throw new RuleViolation('tooManyFieldsInRequest', { max: LIMITS.maxFieldsPerRequest });
    }
    return this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      if (input.length === 0) return [];
      const [docs, roles, existing] = await Promise.all([
        this.documentsOf(tx, templateId),
        this.rolesOf(tx, templateId),
        tx
          .select({ id: templateFields.id, filledBy: templateFields.filledBy })
          .from(templateFields)
          .where(eq(templateFields.templateId, templateId)),
      ]);
      const existingIds = new Set(existing.filter((f) => f.filledBy === 'signer').map((f) => f.id));
      const newCount = input.filter((f) => !f.id).length;
      if (existing.length + newCount > LIMITS.maxFieldsPerEnvelope) {
        throw new RuleViolation('tooManyFields', { max: LIMITS.maxFieldsPerEnvelope });
      }
      const values = input.map((f, index) => {
        if (f.id !== undefined && !(isUuid(f.id) && existingIds.has(f.id))) {
          throw new RuleViolation('unknownField', { index });
        }
        const doc = docs.find((d) => d.id === f.documentId);
        if (!doc) throw new RuleViolation('unknownDocument', { index });
        if (!doc.pages) throw new RuleViolation('documentNotReady', { index });
        assertSignerFieldType(f.type, index);
        const role = roles.find((r) => r.id === f.roleId);
        if (!role) throw new RuleViolation('unknownRole', { index });
        if (role.type !== 'signer') throw new RuleViolation('fieldForCopy', { index });
        const label = blankToNull(f.label);
        const placeholder = f.type === 'text' ? blankToNull(f.placeholder) : null;
        if (
          (label?.length ?? 0) > LIMITS.maxFieldLabelLength ||
          (placeholder?.length ?? 0) > LIMITS.maxFieldLabelLength
        ) {
          throw new RuleViolation('fieldLabelTooLong', { index, max: LIMITS.maxFieldLabelLength });
        }
        const maxLength = f.type === 'text' ? (f.maxLength ?? null) : null;
        // FR-03-023: a Lista holds 2 to 20 different options; other types hold none.
        const options = f.type === 'dropdown' ? normalizeDropdownOptions(f.options) : null;
        if (f.type === 'dropdown' && !options) {
          throw new RuleViolation('invalidField', { index, issues: ['invalidOptions'] });
        }
        const issues = validateFieldPlacement({ ...f, label, maxLength }, doc.pages);
        if (issues.length > 0) throw new RuleViolation('invalidField', { index, issues });
        return {
          ...(f.id ? { id: f.id } : {}),
          organizationId: template.organizationId,
          templateId,
          documentId: f.documentId,
          roleId: f.roleId,
          type: f.type,
          page: f.page,
          x: f.x,
          y: f.y,
          width: f.width,
          height: f.height,
          required: f.type === 'name' || f.type === 'date_signed' ? true : (f.required ?? true),
          label,
          placeholder,
          maxLength,
          style: checkedStyle(f.type, f.style, index),
          options,
        };
      });
      const saved = await tx
        .insert(templateFields)
        .values(values)
        .onConflictDoUpdate({
          target: templateFields.id,
          set: {
            documentId: sql`excluded.document_id`,
            roleId: sql`excluded.role_id`,
            type: sql`excluded.type`,
            page: sql`excluded.page`,
            x: sql`excluded.x`,
            y: sql`excluded.y`,
            width: sql`excluded.width`,
            height: sql`excluded.height`,
            required: sql`excluded.required`,
            label: sql`excluded.label`,
            placeholder: sql`excluded.placeholder`,
            maxLength: sql`excluded.max_length`,
            style: sql`excluded.style`,
            options: sql`excluded.options`,
            updatedAt: sql`now()`,
          },
          setWhere: eq(templateFields.templateId, templateId),
        })
        .returning();
      await this.changed(tx, actor, template, 'fields');
      return saved as TemplateSignerFieldRow[];
    });
  }

  /**
   * FR-05-050..052: places sender fields. A placement with an existing key
   * shows that value again; the settings sent for a key apply to all of its
   * placements (BR-05-10). Returns every sender field of the template.
   */
  async upsertSenderFields(
    actor: Actor,
    templateId: string,
    input: readonly SenderFieldInput[],
  ): Promise<TemplateSenderFieldRow[]> {
    return this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      if (input.length === 0) return [];
      const [docs, existing] = await Promise.all([
        this.documentsOf(tx, templateId),
        tx
          .select({
            id: templateFields.id,
            filledBy: templateFields.filledBy,
            key: templateFields.key,
          })
          .from(templateFields)
          .where(eq(templateFields.templateId, templateId)),
      ]);
      const plan = planSenderFields(input, docs, existing);
      await tx
        .insert(templateFields)
        .values(
          placementValues(plan).map((p) => ({
            ...p,
            organizationId: template.organizationId,
            templateId,
            filledBy: 'sender' as const,
            roleId: null,
          })),
        )
        .onConflictDoUpdate({
          target: templateFields.id,
          set: {
            documentId: sql`excluded.document_id`,
            key: sql`excluded.key`,
            page: sql`excluded.page`,
            x: sql`excluded.x`,
            y: sql`excluded.y`,
            width: sql`excluded.width`,
            height: sql`excluded.height`,
            // FRD-09 D6: the style belongs to each placement, not to the key.
            style: sql`excluded.style`,
            updatedAt: sql`now()`,
          },
          setWhere: and(
            eq(templateFields.templateId, templateId),
            eq(templateFields.filledBy, 'sender'),
          ),
        });
      // BR-05-10: every placement of a key carries the same settings.
      for (const [key, settings] of plan.settings) {
        await tx
          .update(templateFields)
          .set({ ...settingsColumns(settings), updatedAt: sql`now()` })
          .where(
            and(
              eq(templateFields.templateId, templateId),
              eq(templateFields.filledBy, 'sender'),
              eq(templateFields.key, key),
            ),
          );
      }
      await this.changed(tx, actor, template, 'senderFields');
      return inRequestOrder(plan, await this.senderFieldsOf(tx, templateId));
    });
  }

  async deleteFields(actor: Actor, templateId: string, fieldIds: readonly string[]) {
    const ids = fieldIds.filter(isUuid);
    return this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      if (ids.length === 0) return 0;
      const deleted = await tx
        .delete(templateFields)
        .where(and(eq(templateFields.templateId, templateId), inArray(templateFields.id, ids)))
        .returning({ id: templateFields.id });
      await this.changed(tx, actor, template, 'fields');
      return deleted.length;
    });
  }

  /* ───────────── Sharing, duplicating, deleting (FR-05-041..043) ───────────── */

  /** FR-05-041: only the owner shares or unshares (BR-05-02 covers edits by Admins). */
  async setShared(actor: Actor, templateId: string, shared: boolean): Promise<TemplateRow> {
    return this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      if (actor.kind !== 'member' || template.ownerId !== actor.userId) {
        throw new StateConflict('onlyOwnerShares');
      }
      if (template.shared === shared) return template;
      if (shared) await this.assertNameFree(tx, actor, template.name, template.id, true);
      const [row] = await tx
        .update(templates)
        .set({ shared, updatedAt: sql`now()` })
        .where(eq(templates.id, template.id))
        .returning();
      await recordTemplateEvent(tx, actor, row, shared ? 'template.shared' : 'template.unshared');
      return row;
    });
  }

  /** FR-05-042: a private copy, with its own document files. */
  async duplicate(actor: Actor, templateId: string): Promise<TemplateRow> {
    if (actor.kind !== 'member') throw new NotFoundException();
    const source = await this.get(actor, templateId);
    const name = await this.copyName(source.template.name, actor);
    const copies = source.documents.map((d) => ({
      from: d,
      id: randomUUID(),
      key: '',
    }));
    for (const c of copies) c.key = documentKey(actor.organizationId, c.id);
    await Promise.all(copies.map((c) => this.storage.copyObject(c.from.storageKey, c.key)));
    try {
      return await this.db.transaction(async (tx) => {
        await this.assertRoomForTemplate(tx, actor.organizationId);
        const t = source.template;
        const [row] = await tx
          .insert(templates)
          .values({
            organizationId: actor.organizationId,
            ownerId: actor.userId,
            name,
            description: t.description,
            defaultSubject: t.defaultSubject,
            defaultMessage: t.defaultMessage,
            expiryDays: t.expiryDays,
            reminderEnabled: t.reminderEnabled,
            reminderIntervalDays: t.reminderIntervalDays,
            routingEnabled: t.routingEnabled,
          })
          .returning();
        const docIds = new Map(copies.map((c) => [c.from.id, c.id]));
        if (copies.length > 0) {
          await tx.insert(templateDocuments).values(
            copies.map(({ from, id, key }) => ({
              ...omitRowMeta(from),
              id,
              templateId: row.id,
              storageKey: key,
            })),
          );
        }
        const roleIds = new Map(source.roles.map((r) => [r.id, randomUUID()]));
        if (source.roles.length > 0) {
          await tx.insert(templateRoles).values(
            source.roles.map((r) => ({
              ...omitRowMeta(r),
              id: roleIds.get(r.id),
              templateId: row.id,
            })),
          );
        }
        const copiedFields = [
          ...source.fields.map((f) => ({ ...f, roleId: roleIds.get(f.roleId) as string })),
          ...source.senderFields,
        ];
        if (copiedFields.length > 0) {
          await tx.insert(templateFields).values(
            copiedFields.map((f) => ({
              ...omitRowMeta(f),
              id: randomUUID(),
              templateId: row.id,
              documentId: docIds.get(f.documentId) as string,
            })),
          );
        }
        await recordTemplateEvent(tx, actor, row, 'template.created', {
          source: 'duplicate',
          templateId: t.id,
        });
        await recordTemplateEvent(tx, actor, t, 'template.duplicated', { newTemplateId: row.id });
        return row;
      });
    } catch (error) {
      await this.documents.deleteQuietly(copies.map((c) => c.key));
      throw error;
    }
  }

  /** FR-05-043: envelopes made from it keep their copies; `sourceTemplateId` is cleared. */
  /**
   * FR-05-002, AC-05-10: a private template from an envelope the member can
   * manage, in any status. Recipients become roles "Firmante 1", "Copia 1"
   * with no person attached; documents are copied in storage (BR-05-04).
   */
  async saveFromEnvelope(
    actor: Actor,
    envelopeId: string,
    input: { name: string; description?: string | null },
  ): Promise<TemplateRow> {
    if (actor.kind !== 'member') throw new NotFoundException();
    const name = cleanName(input.name);
    const description = cleanDescription(input.description);
    const source = await this.db.transaction(async (tx) => {
      const envelope = await lockEnvelopeFor(tx, actor, envelopeId, null);
      const [docs, people, placed] = await Promise.all([
        tx
          .select()
          .from(documents)
          .where(eq(documents.envelopeId, envelopeId))
          .orderBy(asc(documents.order)),
        tx
          .select()
          .from(recipients)
          .where(eq(recipients.envelopeId, envelopeId))
          .orderBy(asc(recipients.routingOrder), asc(recipients.createdAt), asc(recipients.id)),
        tx.select().from(fields).where(eq(fields.envelopeId, envelopeId)),
      ]);
      return {
        envelope,
        docs,
        people,
        placed: signerFieldsOf(placed),
        senderPlaced: senderFieldsOf(placed),
      };
    });

    const copies = source.docs.map((d) => {
      const id = randomUUID();
      return { from: d, id, key: documentKey(actor.organizationId, id) };
    });
    const made: string[] = [];
    try {
      for (const c of copies) {
        await this.storage.copyObject(c.from.storageKey, c.key);
        made.push(c.key);
      }
      return await this.db.transaction(async (tx) => {
        await this.assertRoomForTemplate(tx, actor.organizationId);
        await this.assertNameFree(tx, actor, name, null);
        const e = source.envelope;
        const [row] = await tx
          .insert(templates)
          .values({
            organizationId: actor.organizationId,
            ownerId: actor.userId,
            name,
            description,
            defaultSubject: e.subject,
            defaultMessage: e.message,
            expiryDays: e.expiryDays,
            reminderEnabled: e.reminderEnabled,
            reminderIntervalDays: e.reminderIntervalDays,
            routingEnabled: e.routingEnabled,
          })
          .returning();
        if (copies.length > 0) {
          await tx.insert(templateDocuments).values(
            copies.map(({ from, id, key }) => ({
              id,
              organizationId: actor.organizationId,
              templateId: row.id,
              name: from.name,
              order: from.order,
              storageKey: key,
              sizeBytes: from.sizeBytes,
              pageCount: from.pageCount,
              pages: from.pages,
              originalHash: from.originalHash,
              contentHash: from.contentHash,
              hasExistingSignatures: from.hasExistingSignatures,
            })),
          );
        }
        const names = roleNamesForRecipients(source.people);
        const keys: string[] = [];
        const roleIds = new Map<string, string>();
        if (source.people.length > 0) {
          await tx.insert(templateRoles).values(
            source.people.map((r, i) => {
              const id = randomUUID();
              roleIds.set(r.id, id);
              const key = roleKeyFor(names[i], keys);
              keys.push(key);
              return {
                id,
                organizationId: actor.organizationId,
                templateId: row.id,
                key,
                name: names[i],
                type: r.type,
                routingOrder: r.routingOrder,
                verificationMethod: r.verificationMethod,
                colour: r.colour,
              };
            }),
          );
        }
        const docIds = new Map(copies.map((c) => [c.from.id, c.id]));
        if (source.placed.length > 0) {
          await tx.insert(templateFields).values(
            source.placed.map((f) => ({
              organizationId: actor.organizationId,
              templateId: row.id,
              documentId: docIds.get(f.documentId) as string,
              roleId: roleIds.get(f.recipientId) as string,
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
            })),
          );
        }
        // FR-05-058: sender fields keep their labels, keys and defaults, never the values.
        if (source.senderPlaced.length > 0) {
          await tx.insert(templateFields).values(
            source.senderPlaced.map((f) => ({
              organizationId: actor.organizationId,
              templateId: row.id,
              documentId: docIds.get(f.documentId) as string,
              filledBy: 'sender' as const,
              roleId: null,
              key: f.key,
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
              multiline: f.multiline,
              minValue: f.minValue,
              maxValue: f.maxValue,
              decimals: f.decimals,
              options: f.options,
              defaultValue: f.defaultValue,
            })),
          );
        }
        await recordTemplateEvent(tx, actor, row, 'template.created', {
          source: 'envelope',
          envelopeId,
        });
        return row;
      });
    } catch (error) {
      await this.documents.deleteQuietly(made);
      throw error;
    }
  }

  async delete(actor: Actor, templateId: string): Promise<void> {
    const keys = await this.db.transaction(async (tx) => {
      const template = await loadTemplate(tx, actor, templateId, true);
      const docs = await this.documentsOf(tx, templateId);
      await recordTemplateEvent(tx, actor, template, 'template.deleted', { name: template.name });
      await tx.delete(templates).where(eq(templates.id, templateId));
      return docs.map((d) => d.storageKey);
    });
    await this.documents.deleteQuietly(keys);
  }

  /* ───────────── helpers ───────────── */

  private async summaries(actor: Actor, rows: TemplateRow[]): Promise<TemplateSummary[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const [docCounts, roles, owners] = await Promise.all([
      this.db
        .select({ templateId: templateDocuments.templateId, n: count() })
        .from(templateDocuments)
        .where(inArray(templateDocuments.templateId, ids))
        .groupBy(templateDocuments.templateId),
      this.db
        .select({
          id: templateRoles.id,
          templateId: templateRoles.templateId,
          key: templateRoles.key,
          name: templateRoles.name,
          type: templateRoles.type,
        })
        .from(templateRoles)
        .where(inArray(templateRoles.templateId, ids))
        .orderBy(asc(templateRoles.routingOrder), asc(templateRoles.createdAt)),
      this.ownerNames([...new Set(rows.map((r) => r.ownerId))]),
    ]);
    const docsOf = new Map(docCounts.map((d) => [d.templateId, d.n]));
    return rows.map((template) => {
      const mine = roles
        .filter((r) => r.templateId === template.id)
        .map(({ id, key, name, type }) => ({ id, key, name, type }));
      const documentCount = docsOf.get(template.id) ?? 0;
      return {
        template,
        documentCount,
        roles: mine,
        gaps: templateGaps({ documentCount, roles: mine }),
        canEdit: canEditTemplate(actor, template),
        ownerName: owners.get(template.ownerId) ?? '',
      };
    });
  }

  private async ownerNames(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(inArray(users.id, ids));
    return new Map(rows.map((u) => [u.id, u.name]));
  }

  private documentsOf(exec: Database | Transaction, templateId: string) {
    return exec
      .select()
      .from(templateDocuments)
      .where(eq(templateDocuments.templateId, templateId))
      .orderBy(asc(templateDocuments.order), asc(templateDocuments.createdAt));
  }

  private rolesOf(exec: Database | Transaction, templateId: string) {
    return exec
      .select()
      .from(templateRoles)
      .where(eq(templateRoles.templateId, templateId))
      .orderBy(asc(templateRoles.routingOrder), asc(templateRoles.createdAt));
  }

  private async senderFieldsOf(tx: Transaction, templateId: string) {
    const rows = await tx
      .select()
      .from(templateFields)
      .where(and(eq(templateFields.templateId, templateId), eq(templateFields.filledBy, 'sender')))
      .orderBy(asc(templateFields.createdAt));
    return templateSenderFieldsOf(rows);
  }

  private async documentInTenant(tx: Transaction, actor: Actor, id: string) {
    if (!isUuid(id)) throw new NotFoundException();
    const [row] = await tx
      .select()
      .from(templateDocuments)
      .where(
        and(
          eq(templateDocuments.organizationId, actor.organizationId),
          eq(templateDocuments.id, id),
        ),
      );
    if (!row) throw new NotFoundException();
    return row;
  }

  private async roleInTenant(tx: Transaction, actor: Actor, id: string) {
    if (!isUuid(id)) throw new NotFoundException();
    const [row] = await tx
      .select()
      .from(templateRoles)
      .where(and(eq(templateRoles.organizationId, actor.organizationId), eq(templateRoles.id, id)));
    if (!row) throw new NotFoundException();
    return row;
  }

  /** One `template.updated` per save, naming what changed (FRD-05 events). */
  private async changed(tx: Transaction, actor: Actor, template: TemplateRow, what: string) {
    await recordTemplateEvent(tx, actor, template, 'template.updated', { changed: [what] });
    return touchTemplate(tx, template.id);
  }

  /** BR-05-07 */
  private async assertRoomForTemplate(tx: Transaction, organizationId: string) {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(templates)
      .where(eq(templates.organizationId, organizationId));
    if (n >= LIMITS.maxTemplatesPerOrganization) {
      throw new RuleViolation('tooManyTemplates', { max: LIMITS.maxTemplatesPerOrganization });
    }
  }

  /** BR-05-07: envelope limit on documents. */
  private async assertRoomForDocument(tx: Transaction, templateId: string): Promise<number> {
    const [{ total, last }] = await tx
      .select({ total: count(), last: max(templateDocuments.order) })
      .from(templateDocuments)
      .where(eq(templateDocuments.templateId, templateId));
    if (total >= LIMITS.maxDocumentsPerEnvelope) {
      throw new RuleViolation('tooManyDocuments', { max: LIMITS.maxDocumentsPerEnvelope });
    }
    return (last ?? 0) + 1;
  }

  /**
   * FR-05-003: names are unique among the templates the member can see. Going
   * shared, the name must also be free among the organization's shared ones.
   */
  private async assertNameFree(
    tx: Transaction,
    actor: Actor,
    name: string,
    exceptId: string | null,
    alsoShared = false,
  ) {
    const sameName = sql`lower(${templates.name}) = ${name.toLowerCase()}`;
    const visible = alsoShared
      ? and(
          eq(templates.organizationId, actor.organizationId),
          sql`(${templates.shared} or ${templateVisibleTo(actor)})`,
        )
      : templateVisibleTo(actor);
    const [clash] = await tx
      .select({ id: templates.id })
      .from(templates)
      .where(and(visible, sameName, exceptId ? ne(templates.id, exceptId) : undefined))
      .limit(1);
    if (clash) throw new RuleViolation('templateNameTaken', { name });
  }

  /** "Contrato (copia)", then "Contrato (copia 2)", … within the name limit. */
  private async copyName(name: string, actor: Actor): Promise<string> {
    const taken = new Set(
      (
        await this.db
          .select({ name: templates.name })
          .from(templates)
          .where(templateVisibleTo(actor))
      ).map((t) => t.name.toLowerCase()),
    );
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? ' (copia)' : ` (copia ${n})`;
      const candidate = name.slice(0, LIMITS.maxTemplateNameLength - suffix.length) + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  private cleanRole(input: TemplateRoleInput & { smsAlreadyChosen?: boolean }) {
    const name = input.name.trim();
    if (!name) throw new RuleViolation('roleNameRequired');
    if (name.length > LIMITS.maxRoleNameLength) {
      throw new RuleViolation('roleNameTooLong', { max: LIMITS.maxRoleNameLength });
    }
    const verificationMethod =
      input.type === 'signer' ? (input.verificationMethod ?? 'email') : 'email';
    if (verificationMethod === 'sms' && !input.smsAlreadyChosen && !smsAvailable(this.env)) {
      throw new RuleViolation('smsUnavailable'); // FR-07-041
    }
    if (
      input.routingOrder !== undefined &&
      !inRange(input.routingOrder, 1, LIMITS.maxRecipientsPerEnvelope)
    ) {
      throw new RuleViolation('invalidRoutingOrder', { max: LIMITS.maxRecipientsPerEnvelope });
    }
    // FR-05-011: an optional fixed person, checked like a recipient (BR-03-06).
    const fixedName = blankToNull(input.fixedName);
    const fixedEmailRaw = blankToNull(input.fixedEmail);
    let fixedEmail: string | null = null;
    if (fixedEmailRaw) {
      fixedEmail = normalizeEmail(fixedEmailRaw);
      if (!fixedEmail) throw new RuleViolation('invalidEmail', { email: fixedEmailRaw });
    }
    if (fixedName && fixedName.length > LIMITS.maxNameLength) {
      throw new RuleViolation('recipientNameTooLong', { max: LIMITS.maxNameLength });
    }
    if (Boolean(fixedName) !== Boolean(fixedEmail)) {
      throw new RuleViolation('fixedPersonIncomplete');
    }
    const fixedPhoneRaw = blankToNull(input.fixedPhone);
    let fixedPhone: string | null = null;
    if (fixedPhoneRaw) {
      fixedPhone = normalizePhone(fixedPhoneRaw);
      if (!fixedPhone) throw new RuleViolation('invalidPhone', { phone: fixedPhoneRaw });
    }
    return {
      name,
      type: input.type,
      routingOrder: input.routingOrder,
      verificationMethod,
      fixedName,
      fixedEmail,
      fixedPhone,
    };
  }
}

function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) throw new RuleViolation('templateNameRequired');
  if (name.length > LIMITS.maxTemplateNameLength) {
    throw new RuleViolation('templateNameTooLong', { max: LIMITS.maxTemplateNameLength });
  }
  return name;
}

function cleanDescription(raw: string | null | undefined): string | null {
  const description = blankToNull(raw);
  if (description && description.length > LIMITS.maxTemplateDescriptionLength) {
    throw new RuleViolation('templateDescriptionTooLong', {
      max: LIMITS.maxTemplateDescriptionLength,
    });
  }
  return description;
}

function inRange(v: number, min: number, max: number): boolean {
  return Number.isInteger(v) && v >= min && v <= max;
}

function assertRoleNameFree(name: string, others: readonly Pick<TemplateRoleRow, 'name'>[]) {
  if (others.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
    throw new RuleViolation('duplicateRoleName', { name });
  }
}

/** A copy's columns without the identity and timestamps of the original row. */
function omitRowMeta<T extends { id: string; createdAt: Date; updatedAt: Date }>(
  row: T,
): Omit<T, 'id' | 'createdAt' | 'updatedAt'> {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = row;
  return rest;
}
