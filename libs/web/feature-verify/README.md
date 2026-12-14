# @signatrak/web/feature-verify

Public verification page at `/verificar` and `/verificar/:code` (FRD-06, FR-06-052..055). Lightweight by rule, like the signer ceremony: HttpClient only, no dashboard data layer. A picked PDF is hashed in the browser and only the hash is sent.

Run `pnpm nx test web-feature-verify` to execute its unit tests.
