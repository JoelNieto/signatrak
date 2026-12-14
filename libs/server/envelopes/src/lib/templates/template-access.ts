import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { and, eq, or, sql, type SQL } from 'drizzle-orm';
import {
  templateEvents,
  templates,
  type DatabaseExecutor,
  type TemplateRow,
  type Transaction,
} from '@signatrak/server/db';
import { isOrgAdmin, type Actor } from '@signatrak/server/core';
import { isUuid } from '@signatrak/shared/domain';

/**
 * BR-05-01: a private template is its owner's; a shared one is the whole
 * organization's. API clients see shared templates only (FRD-08). Anything
 * else, other tenants included, looks like not found (XR-03).
 */
export function templateVisibleTo(actor: Actor): SQL {
  const own = eq(templates.organizationId, actor.organizationId);
  if (actor.kind !== 'member') return and(own, eq(templates.shared, true)) as SQL;
  return and(own, or(eq(templates.shared, true), eq(templates.ownerId, actor.userId))) as SQL;
}

/** BR-05-02: the owner, and Admins or the Owner for shared templates, may change it. */
export function canEditTemplate(actor: Actor, template: Pick<TemplateRow, 'ownerId' | 'shared'>) {
  if (actor.kind !== 'member') return false;
  return template.ownerId === actor.userId || (template.shared && isOrgAdmin(actor));
}

/** Loads a visible template; `forEdit` also row-locks it and checks BR-05-02. */
export async function loadTemplate(
  exec: DatabaseExecutor,
  actor: Actor,
  templateId: string,
  forEdit: false,
): Promise<TemplateRow>;
export async function loadTemplate(
  exec: Transaction,
  actor: Actor,
  templateId: string,
  forEdit: true,
): Promise<TemplateRow>;
export async function loadTemplate(
  exec: DatabaseExecutor,
  actor: Actor,
  templateId: string,
  forEdit: boolean,
): Promise<TemplateRow> {
  if (!isUuid(templateId)) throw new NotFoundException();
  const query = exec
    .select()
    .from(templates)
    .where(and(templateVisibleTo(actor), eq(templates.id, templateId)));
  const [row] = forEdit ? await query.for('update') : await query;
  if (!row) throw new NotFoundException();
  if (forEdit && !canEditTemplate(actor, row)) throw new ForbiddenException();
  return row;
}

/** Marks the template changed (FR-05-040 "last change"). */
export async function touchTemplate(tx: Transaction, templateId: string): Promise<TemplateRow> {
  const [row] = await tx
    .update(templates)
    .set({ updatedAt: sql`now()` })
    .where(eq(templates.id, templateId))
    .returning();
  return row;
}

export const TEMPLATE_EVENT_TYPES = [
  'template.created',
  'template.updated',
  'template.shared',
  'template.unshared',
  'template.duplicated',
  'template.deleted',
  'template.used',
] as const;
export type TemplateEventType = (typeof TEMPLATE_EVENT_TYPES)[number];

/** XR-05 for templates: one append-only row per change (FRD-05 "Data model"). */
export async function recordTemplateEvent(
  exec: DatabaseExecutor,
  actor: Actor,
  template: Pick<TemplateRow, 'id' | 'organizationId'>,
  type: TemplateEventType,
  payload: Record<string, unknown> = {},
): Promise<void> {
  await exec.insert(templateEvents).values({
    organizationId: template.organizationId,
    templateId: template.id,
    type,
    actor:
      actor.kind === 'member'
        ? { kind: 'member', userId: actor.userId }
        : { kind: 'api', apiKeyId: actor.apiKeyId },
    payload,
  });
}
