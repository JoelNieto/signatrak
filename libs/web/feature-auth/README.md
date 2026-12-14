# @signatrak/web/feature-auth

Account screens outside the sender shell (FRD-01): `/crear-cuenta`, `/verificar-correo`, `/iniciar-sesion`, `/iniciar-sesion/codigo`, `/restablecer` and `/sin-organizacion`. Lightweight by rule, like the signer ceremony: it talks to Better Auth's endpoints under `/v1/auth` with HttpClient only and never loads the dashboard data layer. Members are addressed as tú.

Run `pnpm nx test web-feature-auth` to execute its unit tests.
