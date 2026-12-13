import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/server/envelopes',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'server-envelopes',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    // Integration specs need PostgreSQL; they run in the `integration` target.
    exclude: ['**/*.int.spec.ts', '**/node_modules/**'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/libs/server/envelopes',
      provider: 'v8' as const,
    },
  },
}));
