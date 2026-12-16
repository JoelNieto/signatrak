import { and, eq, exists, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { envelopes, recipients, users } from '@signatrak/server/db';
import { isUuid, type EnvelopeStatus } from '@signatrak/shared/domain';
import { isOrgAdmin, type Actor } from '@signatrak/server/core';

/** FR-03-061 quick filters. */
export const QUICK_FILTERS = [
  'needsMySignature',
  'waitingForOthers',
  'completed',
  'drafts',
  'expiredOrDeclined',
] as const;
export type QuickFilter = (typeof QUICK_FILTERS)[number];

export interface EnvelopeListFilter {
  quick?: QuickFilter;
  search?: string;
  statuses?: EnvelopeStatus[];
  senderId?: string;
  from?: Date;
  to?: Date;
}

/** The actor is a recipient of the envelope (matched by the member's email). */
function actorIsRecipient(userId: string, extra?: SQL): SQL {
  return exists(
    sql`(select 1 from ${recipients} inner join ${users} on ${users.email} = ${recipients.email}
         where ${recipients.envelopeId} = ${envelopes.id} and ${users.id} = ${userId}
         ${extra ? sql`and ${extra}` : sql``})`,
  );
}

/**
 * Tenant scope (XR-03) plus visibility (FR-03-063): members see envelopes they
 * sent or are a recipient of; admins and owners see the whole organization.
 */
export function visibleTo(actor: Actor): SQL {
  const tenant = eq(envelopes.organizationId, actor.organizationId);
  // FRD-08 D4: a test key sees only test envelopes, a live key only live ones.
  if (actor.kind === 'api') {
    return and(tenant, eq(envelopes.livemode, actor.mode !== 'test')) as SQL;
  }
  if (isOrgAdmin(actor)) return tenant;
  return and(
    tenant,
    or(
      eq(envelopes.senderId, actor.userId),
      // Recipients only see an envelope once it has been sent.
      actorIsRecipient(actor.userId, sql`${envelopes.status} <> 'draft'`),
    ),
  ) as SQL;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export function filterConditions(actor: Actor, filter: EnvelopeListFilter): SQL[] {
  const conditions: SQL[] = [visibleTo(actor)];
  const me = actor.kind === 'member' ? actor.userId : null;

  switch (filter.quick) {
    case 'needsMySignature':
      if (me) {
        conditions.push(
          inArray(envelopes.status, ['sent', 'viewed']),
          actorIsRecipient(
            me,
            sql`${recipients.type} = 'signer' and ${recipients.status} in ('sent', 'viewed')`,
          ),
        );
      }
      break;
    case 'waitingForOthers':
      conditions.push(inArray(envelopes.status, ['sent', 'viewed']));
      if (me) conditions.push(eq(envelopes.senderId, me));
      break;
    case 'completed':
      conditions.push(eq(envelopes.status, 'completed'));
      break;
    case 'drafts':
      conditions.push(eq(envelopes.status, 'draft'));
      break;
    case 'expiredOrDeclined':
      conditions.push(inArray(envelopes.status, ['expired', 'declined']));
      break;
  }

  if (filter.statuses?.length) conditions.push(inArray(envelopes.status, filter.statuses));
  // The sender filter is for admins only (FR-03-062).
  if (filter.senderId && isUuid(filter.senderId) && isOrgAdmin(actor)) {
    conditions.push(eq(envelopes.senderId, filter.senderId));
  }
  if (filter.from) conditions.push(sql`${envelopes.lastActivityAt} >= ${filter.from}`);
  if (filter.to) conditions.push(sql`${envelopes.lastActivityAt} < ${filter.to}`);

  const term = filter.search?.trim();
  if (term) {
    const pattern = `%${escapeLike(term)}%`;
    conditions.push(
      or(
        ilike(envelopes.title, pattern),
        exists(
          sql`(select 1 from ${recipients} where ${recipients.envelopeId} = ${envelopes.id}
               and (${recipients.name} ilike ${pattern} or ${recipients.email} ilike ${pattern}))`,
        ),
      ) as SQL,
    );
  }
  return conditions;
}
