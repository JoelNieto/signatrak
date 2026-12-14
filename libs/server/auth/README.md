# @signatrak/server/auth

FRD-01 accounts and authentication on Better Auth (FRD-01 Decisions): email and password with a verified address, TOTP with backup codes, Have I Been Pwned, sessions that carry the active organization, Resend for account emails, and the `SessionAuthenticator` that `ActorGuard` uses.

`api-rest` mounts Better Auth's handler at `/v1/auth/*`. Run `pnpm nx run server-auth:integration` against PostgreSQL.
