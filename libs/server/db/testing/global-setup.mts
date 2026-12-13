/**
 * Vitest globalSetup for integration specs (`*.int.spec.ts`): creates a throwaway
 * database, migrates it, exposes it as TEST_DATABASE_URL and drops it afterwards.
 * Point TEST_ADMIN_DATABASE_URL at any database the user can CREATE DATABASE from.
 */
import { resolve } from 'node:path';
import { createTestDatabase, DEFAULT_TEST_ADMIN_URL } from '../src/testing';

export default async function setup() {
  const adminUrl = process.env['TEST_ADMIN_DATABASE_URL'] ?? DEFAULT_TEST_ADMIN_URL;
  const database = await createTestDatabase(
    adminUrl,
    resolve(import.meta.dirname, '../migrations'),
  );
  process.env['TEST_DATABASE_URL'] = database.url;
  return () => database.drop();
}
