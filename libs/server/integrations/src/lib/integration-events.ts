import { and, desc, eq } from 'drizzle-orm';
import { integrationEvents, users, type DatabaseExecutor } from '@signatrak/server/db';

/** BR-08-08: changes to keys and webhooks that the Desarrolladores page lists. */
export const INTEGRATION_EVENT_TYPES = [
  'api_key.created',
  'api_key.renamed',
  'api_key.send_as_changed',
  'api_key.revoked',
  'webhook.created',
  'webhook.updated',
  'webhook.deleted',
  'webhook.secret_rotated',
  'webhook.disabled',
] as const;
export type IntegrationEventType = (typeof INTEGRATION_EVENT_TYPES)[number];

/** Who asked, for the integration log (BR-08-08) and the fresh-session check (BR-01-07). */
export interface RequestInfo {
  ip?: string | null;
  userAgent?: string | null;
  /** When the member's session was created. */
  signedInAt?: Date | null;
}

export interface IntegrationEventInput {
  organizationId: string;
  type: IntegrationEventType;
  /** null for SignaTrak itself (an auto-disabled webhook). */
  actorUserId: string | null;
  request?: RequestInfo;
  payload?: Record<string, unknown>;
}

/** BR-08-08: append-only; call inside the change's own transaction. */
export async function recordIntegrationEvent(
  db: DatabaseExecutor,
  event: IntegrationEventInput,
): Promise<void> {
  await db.insert(integrationEvents).values({
    organizationId: event.organizationId,
    type: event.type,
    actorUserId: event.actorUserId,
    ip: event.request?.ip ?? null,
    userAgent: event.request?.userAgent ?? null,
    payload: event.payload ?? {},
  });
}

export interface IntegrationEventView {
  id: string;
  type: IntegrationEventType;
  actorName: string | null;
  ip: string | null;
  payload: Record<string, unknown>;
  /** The key's name or the webhook's URL, for the log line. */
  subject: string | null;
  occurredAt: Date;
}

/** BR-08-08: newest first, scoped by organization (XR-03). */
export async function listIntegrationEvents(
  db: DatabaseExecutor,
  organizationId: string,
  limit = 50,
): Promise<IntegrationEventView[]> {
  const rows = await db
    .select({
      id: integrationEvents.id,
      type: integrationEvents.type,
      actorName: users.name,
      ip: integrationEvents.ip,
      payload: integrationEvents.payload,
      occurredAt: integrationEvents.occurredAt,
    })
    .from(integrationEvents)
    .leftJoin(users, eq(users.id, integrationEvents.actorUserId))
    .where(and(eq(integrationEvents.organizationId, organizationId)))
    .orderBy(desc(integrationEvents.occurredAt), desc(integrationEvents.id))
    .limit(limit);
  return rows.map((r) => {
    const payload = (r.payload ?? {}) as Record<string, unknown>;
    const subject = [payload['name'], payload['url']].find((v) => typeof v === 'string');
    return {
      ...r,
      type: r.type as IntegrationEventType,
      payload,
      subject: (subject as string | undefined) ?? null,
    };
  });
}
