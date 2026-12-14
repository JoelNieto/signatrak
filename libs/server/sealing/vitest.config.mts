import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/server/sealing',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'server-sealing',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    // Integration specs need PostgreSQL; they run in the `integration` target.
    exclude: ['**/*.int.spec.ts', '**/node_modules/**'],
    // Everything here needs PostgreSQL; the pure rules are tested in shared/domain.
    passWithNoTests: true,
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/libs/server/sealing',
      provider: 'v8' as const,
    },
  },
}));
