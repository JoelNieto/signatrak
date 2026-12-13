import { defineConfig } from 'vitest/config';

/** Integration specs against a real PostgreSQL (see libs/server/db/testing). */
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/server/envelopes-integration',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'server-envelopes:integration',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.int.spec.ts'],
    globalSetup: ['../db/testing/global-setup.mts'],
    testTimeout: 20_000,
    reporters: ['default'],
  },
}));
