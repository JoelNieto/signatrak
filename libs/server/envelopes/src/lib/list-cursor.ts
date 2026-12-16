import { desc, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { ListCursor } from '@signatrak/shared/domain';

/**
 * FR-08-061: lists page by creation time, then id. Postgres keeps microseconds
 * but a cursor carries a JavaScript Date (milliseconds), so both the order and
 * the comparison use the time truncated to milliseconds; rows created in the
 * same millisecond are then ordered by id and none is skipped.
 */
const ms = (column: AnyColumn) => sql`date_trunc('milliseconds', ${column})`;

export function newestFirst(createdAt: AnyColumn, id: AnyColumn): SQL[] {
  return [desc(ms(createdAt)), desc(id)];
}

export function olderThan(createdAt: AnyColumn, id: AnyColumn, at: ListCursor): SQL {
  return sql`(${ms(createdAt)}, ${id}) < (${at.createdAt.toISOString()}::timestamptz, ${at.id}::uuid)`;
}
