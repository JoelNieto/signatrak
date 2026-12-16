# @signatrak/web/feature-docs

Public developer docs at `/docs` (FRD-08, FR-08-069..073): Spanish guides written in Markdown under `src/guides/`, and the API reference at `/docs/api`, which renders `/v1/openapi.json` with Scalar. No account and no dashboard data layer (lightweight).

- Guides are copied to `/docs-content/` by the web app's assets and rendered with `marked`.
- Scalar's standalone bundle is copied from `@scalar/api-reference` to `/docs-content/scalar/standalone.js`, so no third-party script runs on our origin.
- `guides.spec.ts` checks every request in the guides' code samples against `apps/api-rest/openapi.public.json`: method, path and the top-level body fields. Update the guide in the same PR as any public API change, and add an entry to `cambios.md` (FR-08-072).

Run `pnpm nx test web-feature-docs` to execute its unit tests.
