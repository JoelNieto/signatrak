# @signatrak/web/feature-account

"Mi perfil" at `/perfil`, inside the sender shell (FRD-01): name, password change, two-step verification (QR, confirm, recovery codes), active sessions and the account's recent activity. Uses the dashboard data layer (`web/data-access`): GraphQL for the profile and events, Better Auth's `/v1/auth` endpoints for the security actions.

Run `pnpm nx test web-feature-account` to execute its unit tests.
