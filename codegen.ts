import type { CodegenConfig } from '@graphql-codegen/cli';

/**
 * Generates TypedDocumentNode types for the Angular app from the code-first
 * schema emitted by api-graphql. Run `pnpm nx run web-data-access:codegen`.
 */
const config: CodegenConfig = {
  schema: 'apps/api-graphql/schema.gql',
  documents: ['libs/web/**/src/**/*.ts', '!libs/web/data-access/src/lib/gql/**'],
  ignoreNoDocuments: true,
  generates: {
    'libs/web/data-access/src/lib/gql/': {
      preset: 'client',
      presetConfig: { fragmentMasking: false },
      config: {
        useTypeImports: true,
        enumsAsTypes: true,
        scalars: { DateTime: 'string' },
        avoidOptionals: { field: true, inputValue: false },
      },
    },
  },
};

export default config;
