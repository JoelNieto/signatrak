import type { AuditEventRow, EnvelopeRow, FieldRow, RecipientRow } from '@signatrak/server/db';
import type { Actor } from '@signatrak/server/core';
import type {
  PublicAuditEvent,
  PublicEnvelope,
  PublicEnvelopeField,
  PublicRecipient,
  PublicTemplate,
  PublicTemplateSummary,
} from '@signatrak/shared/domain';
import type { EnvelopeParts } from './public-envelopes.service';
import type { TemplateDetail, TemplateSummary } from './templates/templates.service';

/**
 * FRD-08 "Envelope objects": the public shapes. Every object names itself in
 * `object` and carries `livemode`; times are UTC ISO 8601 (XR-02). Signer
 * access tokens and codes never appear (BR-08-05).
 */

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export const livemodeOf = (actor: Actor) => actor.kind !== 'api' || actor.mode !== 'test';

export function templateSummaryObject(actor: Actor, s: TemplateSummary): PublicTemplateSummary {
  return {
    object: 'template',
    id: s.template.id,
    livemode: livemodeOf(actor),
    name: s.template.name,
    description: s.template.description,
    usable: s.gaps.length === 0,
    documentCount: s.documentCount,
    roles: s.roles.map((r) => ({ key: r.key, name: r.name, type: r.type })),
    createdAt: s.template.createdAt.toISOString(),
    updatedAt: s.template.updatedAt.toISOString(),
  };
}

export function templateObject(actor: Actor, t: TemplateDetail): PublicTemplate {
  // BR-05-10: placements with the same key are one field.
  const seen = new Set<string>();
  const fields = t.senderFields.flatMap((f) => {
    if (!f.key || seen.has(f.key)) return [];
    seen.add(f.key);
    return [
      {
        key: f.key,
        type: f.type,
        label: f.label,
        required: f.required,
        options: f.options ?? null,
        defaultValue: f.defaultValue,
      },
    ];
  });
  return {
    object: 'template',
    id: t.template.id,
    livemode: livemodeOf(actor),
    name: t.template.name,
    description: t.template.description,
    usable: t.gaps.length === 0,
    settings: {
      subject: t.template.defaultSubject,
      message: t.template.defaultMessage,
      expiryDays: t.template.expiryDays,
      reminderEnabled: t.template.reminderEnabled,
      reminderIntervalDays: t.template.reminderIntervalDays,
      routingEnabled: t.template.routingEnabled,
    },
    documents: t.documents.map((d) => ({
      object: 'document',
      id: d.id,
      name: d.name,
      order: d.order,
      pageCount: d.pageCount,
    })),
    roles: t.roles.map((r) => ({
      key: r.key,
      name: r.name,
      type: r.type,
      routingOrder: r.routingOrder,
      verificationMethod: r.verificationMethod,
      fixedPerson:
        r.fixedName && r.fixedEmail
          ? { name: r.fixedName, email: r.fixedEmail, phone: r.fixedPhone }
          : null,
    })),
    fields,
    createdAt: t.template.createdAt.toISOString(),
    updatedAt: t.template.updatedAt.toISOString(),
  };
}

export function recipientObject(r: RecipientRow): PublicRecipient {
  return {
    object: 'recipient',
    id: r.id,
    role: r.roleKey,
    type: r.type,
    name: r.name,
    email: r.email,
    phone: r.phone,
    routingOrder: r.routingOrder,
    verificationMethod: r.verificationMethod,
    status: r.status,
    sentAt: iso(r.sentAt),
    viewedAt: iso(r.viewedAt),
    signedAt: iso(r.signedAt),
    declinedAt: iso(r.declinedAt),
    declineReason: r.declineReason,
  };
}

/** FR-05-050: one entry per sender-field key, with its value. */
export function senderFieldObjects(rows: readonly FieldRow[]): PublicEnvelopeField[] {
  const byKey = new Map<string, PublicEnvelopeField>();
  for (const f of rows) {
    if (!f.key || byKey.has(f.key)) continue;
    byKey.set(f.key, { key: f.key, type: f.type, label: f.label, value: f.value });
  }
  return [...byKey.values()];
}

export function envelopeObject(
  e: EnvelopeRow,
  parts: EnvelopeParts,
  senderName: string,
): PublicEnvelope {
  return {
    object: 'envelope',
    id: e.id,
    livemode: e.livemode,
    status: e.status,
    title: e.title,
    subject: e.subject,
    message: e.message,
    templateId: e.sourceTemplateId,
    sender: { userId: e.senderId, name: senderName },
    settings: {
      expiresInDays: e.expiryDays,
      reminders: e.reminderEnabled,
      reminderIntervalDays: e.reminderIntervalDays,
      routingEnabled: e.routingEnabled,
    },
    metadata: e.metadata ?? {},
    documents: parts.documents.map((d) => ({
      object: 'document',
      id: d.id,
      name: d.name,
      order: d.order,
      pageCount: d.pageCount,
      sha256AtSend: d.hashAtSend,
    })),
    recipients: parts.recipients.map(recipientObject),
    fields: senderFieldObjects(parts.senderFields),
    voidReason: e.voidReason,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    sentAt: iso(e.sentAt),
    expiresAt: iso(e.expiresAt),
    completedAt: iso(e.completedAt),
    voidedAt: iso(e.voidedAt),
  };
}

/** As `AuditActor` stores it (libs/server/audit). */
interface StoredAuditActor {
  kind?: string;
  userId?: string;
  recipientId?: string;
  apiKeyId?: string;
  name?: string | null;
  email?: string | null;
}

export function auditEventObject(row: AuditEventRow, index: number): PublicAuditEvent {
  const actor = (row.actor ?? {}) as StoredAuditActor;
  return {
    object: 'audit_event',
    id: row.id,
    sequence: index + 1,
    type: row.type,
    actor: {
      kind: actor.kind ?? 'system',
      id: actor.userId ?? actor.recipientId ?? actor.apiKeyId ?? null,
      name: actor.name ?? null,
      email: actor.email ?? null,
    },
    ip: row.ip,
    userAgent: row.userAgent,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    hash: row.hash,
    occurredAt: row.occurredAt.toISOString(),
  };
}
