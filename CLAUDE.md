# SignaTrak — notes for Claude

- Read `README.md` first; specs index in `docs/README.md`, stack in `docs/tech-stack.md`.
- Run tasks through Nx with pnpm: `pnpm nx run-many -t lint typecheck test build`,
  or `pnpm nx affected -t ...`. Don't call vitest/tsc/eslint directly.
- Business logic goes in `libs/`; `apps/` only wire transports. Respect the ESLint
  module-boundary tags (`scope:*`, `type:*`, `lightweight`).
- Pure rules belong in `libs/shared/domain` with unit tests named after the FRD IDs
  (FR-/BR-/XR-/AC-). Cite the ID in a comment where a rule is implemented.
- Every service method takes an `Actor` and scopes by `organizationId` (XR-03).
  Cross-tenant access must look like not found.
- User-facing text: add keys to `libs/shared/i18n/src/lib/messages/es-PA.json`; never
  hard-code Spanish strings in components. Senders are tú, signers usted.
- Styling: only the design-system tokens (Tailwind theme in `libs/web/ui/src/styles/tokens.css`).
  Seal gold only for certification. Never retype the wordmark; use the logo files.
- After changing GraphQL resolvers or web operations: `pnpm codegen`, and commit the
  generated `schema.gql`, `gql/` and `openapi.json`.
- After changing the Drizzle schema: `pnpm db:generate --name=<change>` and commit the migration.
- The signer ceremony (`libs/web/feature-signing`) must not import `web/data-access`.
