import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/libs/server/integrations',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'server-integrations',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    exclude: ['**/*.int.spec.ts', '**/node_modules/**'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/libs/server/integrations',
      provider: 'v8' as const,
    },
  },
}));
