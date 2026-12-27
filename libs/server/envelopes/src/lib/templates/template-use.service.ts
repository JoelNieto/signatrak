import { randomUUID } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import {
  documents,
  envelopes,
  fields,
  organizations,
  recipients,
  templates,
  type Database,
  type EnvelopeRow,
  type TemplateRoleRow,
} from '@signatrak/server/db';
import {
  DATABASE,
  documentKey,
  RuleViolation,
  SERVER_ENV,
  smsAvailable,
  StorageService,
  type Actor,
  type ServerEnv,
} from '@signatrak/server/core';
import {
  envelopeDefaultsFrom,
  metadataProblem,
  readOrganizationSettings,
  type VerificationMethod,
} from '@signatrak/shared/domain';
import { DocumentsService } from '../documents.service';
import { checkDuplicates, normalizeRecipient, type CleanRecipient } from '../draft-editor.service';
import { readSenderValues, type SenderValueInput } from '../sender-fields';
import { loadTemplate, recordTemplateEvent } from './template-access';
import { TemplatesService } from './templates.service';

/** FR-05-030: who fills a role. Blank name and email leave the role empty (FR-05-033). */
export interface RoleFill {
  key: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface UseTemplateInput {
  fills: RoleFill[];
  /** BR-03-05: the sender confirmed the same person is both Firmante and Copia. */
  confirmSignerAndCopy?: boolean;
  /**
   * FR-05-053, FR-05-059: sender values by key. A key left out takes its
   * default; required ones may stay empty until send (FR-05-054).
   */
  fields?: readonly SenderValueInput[];
  /** FRD-08: the integrator's string pairs, kept on the envelope. */
  metadata?: Record<string, string>;
}

export interface DroppedRole {
  key: string;
  name: string;
  fieldCount: number;
}

export interface UseTemplateResult {
  envelope: EnvelopeRow;
  /** FR-05-033: roles left empty, with the fields removed from the draft. */
  droppedRoles: DroppedRole[];
}

const TITLE_PLACEHOLDER = /\{t[ií]tulo\}/gu;

/** FRD-05: "Usar plantilla" — copy a template into a new draft envelope (BR-05-03). */
@Injectable()
export class TemplateUseService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly templatesService: TemplatesService,
    private readonly documents: DocumentsService,
    @Inject(SERVER_ENV)
    private readonly env: Pick<
      ServerEnv,
      'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM'
    >,
  ) {}

  /** FR-05-031: a draft with copies of the documents, fields on the new recipients, and settings. */
  async use(actor: Actor, templateId: string, input: UseTemplateInput): Promise<UseTemplateResult> {
    // FRD-08 D2, BR-08-03: an API key creates envelopes as its send-as member.
    const senderId = actor.kind === 'member' ? actor.userId : actor.sendAsUserId;
    if (!senderId) throw new NotFoundException();
    const metadataIssue = metadataProblem(input.metadata);
    if (metadataIssue) throw new RuleViolation(metadataIssue);
    const source = await this.templatesService.get(actor, templateId);
    // FR-05-004, AC-05-12
    if (source.gaps.length > 0)
      throw new RuleViolation('templateIncomplete', { gaps: source.gaps });

    const people = this.fillRoles(source.roles, input);
    // BR-05-11: checked before anything is copied, naming the key.
    const given = readSenderValues(input.fields ?? [], source.senderFields);
    const kept = new Set(people.map((p) => p.role.id));
    const droppedRoles: DroppedRole[] = source.roles
      .filter((r) => !kept.has(r.id))
      .map((r) => ({
        key: r.key,
        name: r.name,
        fieldCount: source.fields.filter((f) => f.roleId === r.id).length,
      }));

    // BR-05-04: copies in object storage, made before the transaction and removed if it fails.
    const copies = source.documents.map((d) => {
      const id = randomUUID();
      return { from: d, id, key: documentKey(actor.organizationId, id) };
    });
    const made: string[] = [];
    try {
      for (const c of copies) {
        await this.storage.copyObject(c.from.storageKey, c.key);
        made.push(c.key);
      }
      const envelope = await this.db.transaction(async (tx) => {
        // Re-check it still exists and is visible: it may have been deleted or unshared meanwhile.
        const template = await loadTemplate(tx, actor, templateId, false);
        const [org] = await tx
          .select({ settings: organizations.settings })
          .from(organizations)
          .where(eq(organizations.id, actor.organizationId));
        // BR-05-06: empty settings take the organization default now, not when saved.
        const defaults = envelopeDefaultsFrom(readOrganizationSettings(org?.settings));
        const title = template.name;
        const [row] = await tx
          .insert(envelopes)
          .values({
            organizationId: actor.organizationId,
            senderId,
            title,
            // FR-05-021
            subject: template.defaultSubject?.replace(TITLE_PLACEHOLDER, title) ?? null,
            message: template.defaultMessage,
            routingEnabled: template.routingEnabled,
            expiryDays: template.expiryDays ?? defaults.expiryDays,
            reminderEnabled: template.reminderEnabled ?? defaults.reminderEnabled,
            reminderIntervalDays: template.reminderIntervalDays ?? defaults.reminderIntervalDays,
            sourceTemplateId: template.id,
            sourceTemplateName: template.name,
            // FRD-08 D4: test keys make test envelopes.
            livemode: actor.kind === 'api' ? actor.mode !== 'test' : true,
            metadata: { ...(input.metadata ?? {}) },
            createdByApiKeyId: actor.kind === 'api' ? actor.apiKeyId : null,
          })
          .returning();

        if (copies.length > 0) {
          // BR-05-05: the copy keeps the hashes taken at upload.
          await tx.insert(documents).values(
            copies.map(({ from, id, key }) => ({
              id,
              organizationId: actor.organizationId,
              envelopeId: row.id,
              name: from.name,
              order: from.order,
              storageKey: key,
              sizeBytes: from.sizeBytes,
              pageCount: from.pageCount,
              pages: from.pages,
              originalHash: from.originalHash,
              contentHash: from.contentHash,
              hasExistingSignatures: from.hasExistingSignatures,
              processedAt: new Date(),
            })),
          );
        }

        const recipientIds = new Map(people.map((p) => [p.role.id, randomUUID()]));
        await tx.insert(recipients).values(
          people.map(({ role, person }) => ({
            id: recipientIds.get(role.id) as string,
            organizationId: actor.organizationId,
            envelopeId: row.id,
            type: role.type,
            roleKey: role.key,
            name: person.name,
            email: person.email,
            phone: person.phone,
            routingOrder: role.routingOrder,
            verificationMethod: person.verificationMethod,
            colour: role.type === 'signer' ? role.colour : null,
          })),
        );

        const docIds = new Map(copies.map((c) => [c.from.id, c.id]));
        const placed = source.fields.filter((f) => recipientIds.has(f.roleId));
        if (placed.length > 0) {
          await tx.insert(fields).values(
            placed.map((f) => ({
              organizationId: actor.organizationId,
              envelopeId: row.id,
              documentId: docIds.get(f.documentId) as string,
              recipientId: recipientIds.get(f.roleId) as string,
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

        if (source.senderFields.length > 0) {
          await tx.insert(fields).values(
            source.senderFields.map((f) => ({
              organizationId: actor.organizationId,
              envelopeId: row.id,
              documentId: docIds.get(f.documentId) as string,
              filledBy: 'sender' as const,
              recipientId: null,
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
              value: given.has(f.key) ? (given.get(f.key) ?? null) : f.defaultValue,
            })),
          );
        }

        // Counting a use is not an edit, so updatedAt stays as it was.
        await tx
          .update(templates)
          .set({ timesUsed: sql`${templates.timesUsed} + 1` })
          .where(eq(templates.id, template.id));
        await recordTemplateEvent(tx, actor, template, 'template.used', {
          envelopeId: row.id,
          droppedRoles: droppedRoles.map((r) => r.key),
        });
        return row;
      });
      return { envelope, droppedRoles };
    } catch (error) {
      await this.documents.deleteQuietly(made);
      throw error;
    }
  }

  /**
   * FR-05-030, FR-05-033, AC-05-07, AC-05-08: a fill wins over the fixed person;
   * a role with neither is left out. At least one signer must remain.
   */
  private fillRoles(
    roles: readonly TemplateRoleRow[],
    input: UseTemplateInput,
  ): { role: TemplateRoleRow; person: CleanRecipient }[] {
    const byKey = new Map(roles.map((r) => [r.key, r]));
    const fills = new Map<string, RoleFill>();
    for (const fill of input.fills) {
      if (!byKey.has(fill.key)) throw new RuleViolation('unknownRole', { key: fill.key });
      if (fills.has(fill.key)) throw new RuleViolation('duplicateRoleFill', { key: fill.key });
      fills.set(fill.key, fill);
    }

    const people: { role: TemplateRoleRow; person: CleanRecipient }[] = [];
    for (const role of roles) {
      const fill = fills.get(role.key);
      const given = fill && (fill.name?.trim() || fill.email?.trim());
      const name = given ? (fill.name ?? '') : (role.fixedName ?? '');
      const email = given ? (fill.email ?? '') : (role.fixedEmail ?? '');
      const phone = given ? fill.phone : role.fixedPhone;
      if (!name.trim() && !email.trim()) continue;

      // FRD-07: without an SMS provider, signers verify by email instead.
      let verificationMethod: VerificationMethod = role.verificationMethod;
      if (verificationMethod === 'sms' && !smsAvailable(this.env)) verificationMethod = 'email';
      const person = normalizeRecipient({
        type: role.type,
        name,
        email,
        phone,
        verificationMethod,
      });
      checkDuplicates(
        person,
        people.map((p) => p.person),
        input.confirmSignerAndCopy === true,
      );
      people.push({ role, person });
    }
    if (!people.some((p) => p.role.type === 'signer')) {
      throw new RuleViolation('templateNeedsSigner');
    }
    return people;
  }
}
