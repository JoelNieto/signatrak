# SignaTrak

Electronic signatures for Panamanian businesses: upload a PDF, place fields, send it
to signers, and get a sealed PDF with a certificate of completion that anyone can verify.

This repository holds the MVP. Behaviour is specified in the FRDs ([docs/](docs/README.md)),
the stack in [docs/tech-stack.md](docs/tech-stack.md), and the look in the SignaTrak
design system ([tokens](docs/design/tokens.json)).

## Stack

Nx monorepo · Angular 22 (zoneless, signals) · Tailwind CSS 4 · TanStack Query +
GraphQL Codegen + graphql-request + graphql-ws · NestJS 12 · Drizzle ORM · PostgreSQL ·
S3-compatible object storage (SeaweedFS locally).

## Layout

```
apps/
  web/                 Angular app: sender dashboard (tú) and signer ceremony (usted)
  web-e2e/             Playwright tests
  api-graphql/         Internal GraphQL API for the web app (+ subscriptions)
  api-rest/            Public REST API + OpenAPI: files, signer ceremony, webhooks
libs/
  shared/domain/       Enums, limits and pure business rules (status, routing, expiry, send checks)
  shared/i18n/         es-PA message catalog and Panama date formatting
  server/db/           Drizzle schema, migrations, seed
  server/core/         Config, actor/tenancy guard, database and storage providers
  server/envelopes/    Envelope service, visibility rules, DataLoaders
  web/ui/              Design tokens (Tailwind theme), StatusBadge, button, translate pipe
  web/data-access/     GraphQL client, generated types, queryKeys, query options, live updates
  web/feature-*/       Routed pages (envelopes, signing)
docs/                  Tech stack, specs index, design tokens
```

Business logic lives in `libs/`; the apps are thin transports. Module boundaries are
enforced by ESLint tags (`scope:*`, `type:*`, `lightweight`).

## Getting started

Requirements: Node 22+, pnpm 10, Docker, and a PostgreSQL 17 server you run yourself
(Docker Compose starts only storage and email). Create a `signatrak` role with password
`signatrak`, the `CREATEDB` privilege (integration specs create and drop their own
databases) and a `signatrak` database, or change `DATABASE_URL` in `.env` to match yours.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
docker compose up -d
```

```bash
pnpm db:migrate && pnpm db:seed
```

```bash
pnpm dev
```

- Web app: http://localhost:4200 (proxies `/graphql` and `/v1` to the APIs)
- GraphQL: http://localhost:3000/graphql
- Email preview: http://localhost:4200/dev/correos (every email with sample data, HTML and text)
- REST docs (OpenAPI): http://localhost:3001/docs
- SeaweedFS file browser: http://localhost:8888/buckets/ · Mailpit: http://localhost:8025

Sign in at http://localhost:4200/iniciar-sesion as `duena@ejemplo.com` (owner) or
`miembro@ejemplo.com` (member), password `contraseña de desarrollo` (seed only), or create
an account at `/crear-cuenta`. Account emails (verification codes, reset links) land in
Mailpit at http://localhost:8025 when `MAILPIT_URL` is set, as in `.env.example`. Outside production the APIs still accept `x-dev-user-id`, `x-dev-org-id`
and `x-dev-role` headers when no session comes with the request (scripts and integration
tests); production ignores them.

## Everyday commands

| Task                                             | Command                                                                       |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| Lint, typecheck, test, build everything          | `pnpm nx run-many -t lint typecheck test build`                               |
| Only what changed                                | `pnpm nx affected -t lint typecheck test build`                               |
| E2E (Playwright)                                 | `pnpm e2e`                                                                    |
| Check what signers download (FR-04-052)          | `pnpm nx run web:signing-bundle`                                              |
| Change the DB schema                             | edit `libs/server/db/src/lib/schema`, then `pnpm db:generate --name=<change>` |
| Regenerate GraphQL schema, web types and OpenAPI | `pnpm codegen`                                                                |

`apps/api-graphql/schema.gql`, `apps/api-rest/openapi.json` and
`libs/web/data-access/src/lib/gql/` are generated and committed; CI fails if they drift.

## Conventions

- Requirement IDs from the FRDs (`FR-03-041`, `BR-03-10`, `XR-03`, `AC-03-06`) are cited in
  code comments and test names, so behaviour can be traced back to the spec.
- All user-facing copy is Spanish (Panamá) in `libs/shared/i18n`; senders are _tú_,
  signers are _usted_. Times are stored in UTC and shown in America/Panama.
- Every query is scoped by organization (XR-03). Another tenant's data is reported as not found.
