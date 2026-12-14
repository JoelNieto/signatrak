# SignTrak — Tech Stack Decisions

_Decided: 2026-12-12_

## Summary
| Layer | Choice |
|---|---|
| Monorepo | Nx |
| Frontend | Angular (signals, zoneless) |
| Styling | Tailwind CSS (brand tokens in theme config) |
| Frontend data | TanStack Query (`@tanstack/angular-query`, stable) + GraphQL Codegen (`TypedDocumentNode`) + thin fetch client (e.g. `graphql-request`); `graphql-ws` for subscriptions. No Apollo. |
| Backend | NestJS |
| API | Hybrid: GraphQL for the internal Angular app; REST + OpenAPI for everything else |
| ORM | Drizzle |
| Database | PostgreSQL |
| Job queue | pg-boss, in the `pgboss` schema of the same database; jobs are inserted in the caller's Drizzle transaction (FRD-07) |
| Email | Resend in deployed environments, Mailpit locally (FRD-01, FRD-07) |

## API split
**GraphQL (`api-graphql`)** — internal only, consumed by the Angular app
- Dashboard, envelope detail, template builder (nested envelope → documents → recipients → fields → audit events)
- Subscriptions for live signing status

**REST (`api-rest`)** — documented with OpenAPI
- Public developer API (idempotency keys, per-endpoint rate limits, SDK generation)
- File upload/download via presigned URLs to object storage; signed PDF + certificate as binary GET
- External signer ceremony (token-based, minimal surface)
- Outbound webhooks to integrators

**MCP server** — calls shared services (or the public REST API)

## Structure
All business logic (envelopes, signing, audit trail, PDF handling) lives in shared Nx `libs/`. Transports (GraphQL, REST, MCP) are thin wrappers over the same services.

## Notes / guardrails
- Drizzle and NestJS code-first GraphQL don't share types: keep `@ObjectType` classes thin or generate them from the Drizzle schema.
- DataLoader from day one (nested relations → N+1).
- GraphQL: query depth/complexity limits, introspection disabled in production.
- TanStack Query: no normalized cache — invalidate by key. Centralize keys in a `queryKeys` factory lib (`['envelopes', filters]`, `['envelope', id]`, `['templates', ...]`). Subscription events → `invalidateQueries` / `setQueryData`.
- Signer page stays lightweight: plain `HttpClient` or a few queries, without pulling in the dashboard data layer.
