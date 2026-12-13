import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

/** A transaction handle; services accept either so they can join a caller's transaction. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type DatabaseExecutor = Database | Transaction;

export interface DatabaseHandle {
  db: Database;
  pool: Pool;
}

/** Creates a pooled connection. The pool connects lazily on the first query. */
export function createDatabase(connectionString: string): DatabaseHandle {
  const pool = new Pool({ connectionString, max: 10 });
  return { db: drizzle(pool, { schema, casing: 'snake_case' }), pool };
}
