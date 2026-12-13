import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './libs/server/db/src/lib/schema/index.ts',
  out: './libs/server/db/migrations',
  casing: 'snake_case',
  dbCredentials: {
    url: process.env['DATABASE_URL'] ?? 'postgres://signatrak:signatrak@localhost:5432/signatrak',
  },
  strict: true,
});
