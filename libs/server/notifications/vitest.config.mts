import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/server/notifications',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'server-notifications',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    exclude: ['**/*.int.spec.ts', '**/node_modules/**'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/libs/server/notifications',
      provider: 'v8' as const,
    },
  },
}));
