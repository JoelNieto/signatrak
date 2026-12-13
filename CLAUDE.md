# SignaTrak — notes for Claude

- Read `README.md` first; specs index in `docs/README.md`, the FRDs themselves in `docs/frd/`,
  stack in `docs/tech-stack.md`. Implement behaviour from the FRD text, citing its IDs.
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

<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

## General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->
