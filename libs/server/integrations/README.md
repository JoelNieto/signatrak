# @signatrak/server/integrations

FRD-08 public API plumbing: API keys (`ApiKeysService`), the `ApiKeyGuard` with per-key rate limits and scopes, `Idempotency-Key` replay, problem+json errors, request ids and the integration log (BR-08-08). Controllers in `apps/api-rest` opt in with `@PublicApi()` and `@RequireScopes(...)`.

Run `pnpm nx test server-integrations` for unit tests and `pnpm nx run server-integrations:integration` against PostgreSQL.
