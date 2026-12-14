import { defineConfig } from 'vitest/config';

/** Integration specs against a real PostgreSQL (see libs/server/db/testing). */
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/server/notifications-integration',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'server-notifications:integration',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.int.spec.ts'],
    globalSetup: ['../db/testing/global-setup.mts'],
    testTimeout: 20_000,
    // The scheduled-job specs move the clock days ahead across the whole database,
    // so integration files must not run at the same time.
    fileParallelism: false,
    reporters: ['default'],
  },
}));
