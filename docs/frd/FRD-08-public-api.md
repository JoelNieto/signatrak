# SignaTrak MVP — FRD-08 Public API and webhooks

Dec 16, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-16 (doc revision 32). The doc on claude.ai (https://claude.ai/artifact/CvMH2UtV6wdDzkm4JNhb16) is where it is edited; re-export here when it changes. Approved 2026-12-16.

## Summary and scope

FRD-08 lets a developer create and send an envelope from a template through REST, follow it, download the sealed result and receive its status by webhook (FRD-00 goal 5). It is the last unwritten MVP spec. The tables `api_keys`, `webhook_subscriptions` and `idempotency_keys` already exist, `ApiClientActor` is already in `libs/server/core`, and `createDraft` already refuses API actors (`apiCreatesFromTemplate`), so this FRD fills those in rather than starting fresh.

**Users:** the developer at a customer or partner (for example Skooltrak or Peopletrak) who integrates SignaTrak, and the organization Admin who issues keys and webhooks.

**In scope:** API keys with scopes and test/live modes; REST endpoints for templates, envelopes, recipients, documents and downloads; webhook subscriptions, signing and retries; versioning, pagination, errors, idempotency and rate limits; the OpenAPI 3.1 document and a public reference page; the Admin screens under Organización > Desarrolladores.

**Out of scope:** creating envelopes from raw PDFs by API; embedded signing inside the customer's own page; partner sub-accounts; billing and usage limits per plan (pricing is still a proposal); generated SDKs; the MCP server; the mobile app, which uses internal GraphQL (FRD-09). Each is a candidate for a later FRD, and the Decisions section names the ones that were close calls.

## Decisions

Joel approved all twelve decisions as recommended on 16/12/2026. Each row gives the decision and the main alternative that was set aside.

| # | Topic | Recommendation | Main alternative | Status |
| --- | --- | --- | --- | --- |
| D1 | Authentication | Organization API keys sent as `Authorization: Bearer`. Owner or Admin creates them; the secret is shown once and only its hash is stored. | OAuth 2.0 client credentials, which suits partners later but costs a token endpoint now. | Approved |
| D2 | Who the API acts as | Each key names a "send as" member (default: its creator). Envelopes it creates have that member as sender, so emails, the list and hand-over work unchanged. | A synthetic "API" sender per organization, which needs new copy and breaks FRD-02 hand-over. | Approved |
| D3 | Scopes | Four scopes: `templates:read`, `envelopes:read`, `envelopes:write`, `webhooks:manage`. A key with no scopes cannot be made. | One full-access key type, simpler but every leaked key can do everything. | Approved |
| D4 | Test mode | `stk_test_` keys create test envelopes: real emails, "PRUEBA" watermark, a test seal, hidden from /verificar and from usage counts. `stk_live_` keys do the real thing. | No sandbox in the MVP; developers test in a second organization. | Approved |
| D5 | Creating envelopes | From a template only (keeps FRD-05's rule): roles by key, sender fields by key, optional subject, message and settings, `send: true` to send in the same call. | Also upload PDFs with field coordinates or anchor text, which doubles the surface and the validation. | Approved |
| D6 | Template visibility | API keys see shared templates only (BR-05-01), never anyone's private ones. Answers FRD-05's open question. | Also the private templates of the key's "send as" member. | Approved |
| D7 | Webhook format | Follow the Standard Webhooks spec: `webhook-id`, `webhook-timestamp`, `webhook-signature` (HMAC-SHA256), JSON body with the event and an envelope snapshot. | A custom `Signatrak-Signature` header, which works but every integrator writes their own verifier. | Approved |
| D8 | Webhook delivery | pg-boss jobs with 8 retries over about 4 days; a subscription failing for 3 days is disabled and Admins are emailed. Up to 10 subscriptions per organization. | Fewer retries (24 h) and no auto-disable. | Approved |
| D9 | Versioning | Version in the URL (`/v1`, already in place). Adding fields or events is not breaking; a breaking change ships as `/v2` with 12 months of overlap. | Date-based versions in a header, Stripe-style, which needs a per-key version pin. | Approved |
| D10 | Rate limits | Per key: 120 requests a minute, and 20 envelope creations a minute (test keys 10). `RateLimit-*` headers and 429 with `Retry-After`. Plan-based limits wait for billing. | Per organization only, which lets one noisy integration block the others. | Approved |
| D11 | Docs language | English paths and field names; Spanish descriptions in the OpenAPI document and the reference page at `/docs/api`, using Scalar. Error `code`s in English, `detail` in Spanish. | Docs in English only, the usual choice for APIs but at odds with XR-01. | Approved |
| D12 | Partner accounts | Out of the MVP. Skooltrak and Peopletrak use one SignaTrak organization per school or company, each with its own keys, until a Partner FRD adds sub-accounts. | Sub-accounts now: a partner key that creates and acts in child organizations. | Approved |

## API keys and authentication

A request authenticates with `Authorization: Bearer stk_live_<prefix>_<secret>` and becomes an `ApiClientActor` scoped to the key's organization (XR-03). Session cookies are never accepted on the public routes, and keys are never accepted on GraphQL.

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-08-001 | An Owner or Admin creates a key under Organización > Desarrolladores with a name, mode (prueba or producción), scopes and a "send as" member. Creating a key needs a fresh session (BR-01-07). | Must |
| FR-08-002 | The full key is shown once, with a copy button. SignaTrak stores the 8-character public prefix and an HMAC-SHA256 hash of the secret under a server pepper; the secret cannot be shown again. | Must |
| FR-08-003 | The key list shows name, mode, prefix, scopes, send-as member, created by, created at and last used (updated at most once a minute). | Must |
| FR-08-004 | An Admin can rename or revoke a key. Revocation takes effect on the next request; a revoked key gets 401. Keys are not edited for scopes: make a new one. | Must |
| FR-08-005 | The key format is `stk_<mode>_<prefix>_<secret>` with 32 random bytes of secret in base62, so secret scanners (GitHub push protection) can be registered for it. | Should |
| FR-08-006 | The send-as member must hold a role that can send. If they leave the organization, the key stops working (401 `keySenderInactive`) until an Admin picks another member, and Admins get an email. | Must |
| FR-08-007 | Every request with a key records `lastUsedAt` and writes the key id as actor on any audit event it causes (FRD-06), so the trail reads "API: \<key name> en nombre de \<member>". | Must |

**Scopes (D3)**

| Scope | Allows |
| --- | --- |
| `templates:read` | List and read shared templates, with roles and sender-field keys |
| `envelopes:read` | List and read envelopes, recipients, audit trail; download documents and certificate |
| `envelopes:write` | Create from template, send, void, remind, correct a recipient, extend expiry |
| `webhooks:manage` | Create, list, update, delete and test webhook subscriptions |

A key without the scope gets 403 `insufficientScope` naming the scope. BR-02-10 already says the organization's two-step requirement does not apply to keys.

## Endpoints

Twenty-three endpoints under `/v1` cover the MVP. Each one is a thin controller in `api-rest` over the existing services in `libs/server/envelopes`, `libs/server/sealing` and a new `libs/server/integrations`; no business rule lives in a controller.

| Method and path | Scope | Purpose |
| --- | --- | --- |
| `GET /v1/templates` | templates:read | List shared templates (D6), newest first, filter by name |
| `GET /v1/templates/{id}` | templates:read | Template with documents, roles (key, type, routing order, verification, fixed person) and sender fields (key, type, required, options) |
| `POST /v1/envelopes` | envelopes:write | Create a draft from `templateId`, `recipients: [{role, name, email, phone?}]`, `fields: [{key, value}]`, optional `subject`, `message`, `expiresInDays`, `reminders`, `metadata`, and `send` |
| `POST /v1/envelopes/{id}/send` | envelopes:write | Send a draft (FR-03-041); runs the same checks as the app |
| `GET /v1/envelopes` | envelopes:read | List the organization's envelopes; filter by status, template, sender, created or updated after, `metadata` key and value |
| `GET /v1/envelopes/{id}` | envelopes:read | Envelope with status, recipients and their status, documents, sender-field values, timestamps |
| `PATCH /v1/envelopes/{id}` | envelopes:write | Edit a draft's subject, message, settings and metadata |
| `DELETE /v1/envelopes/{id}` | envelopes:write | Delete a draft (sent envelopes are voided, never deleted) |
| `POST /v1/envelopes/{id}/void` | envelopes:write | Void with a reason (FR-03-055) |
| `POST /v1/envelopes/{id}/remind` | envelopes:write | Remind pending signers now, same limits as the app |
| `POST /v1/envelopes/{id}/extend` | envelopes:write | Extend expiry (FR-03-054) |
| `PATCH /v1/envelopes/{id}/recipients/{recipientId}` | envelopes:write | Correct name, email or phone (FR-03-053) |
| `GET /v1/envelopes/{id}/audit-trail` | envelopes:read | The audit events, oldest first, as FRD-06 stores them |
| `GET /v1/envelopes/{id}/documents/{documentId}` | envelopes:read | Original or, once completed, sealed PDF (302 to a short-lived signed URL, XR-06) |
| `GET /v1/envelopes/{id}/download` | envelopes:read | Combined sealed PDF or certificate (`?part=`), the same files as FRD-06 |
| `GET /v1/webhooks` and `POST /v1/webhooks` | webhooks:manage | List and create subscriptions |
| `GET`, `PATCH`, `DELETE /v1/webhooks/{id}` | webhooks:manage | Read, change URL, events or status, delete |
| `POST /v1/webhooks/{id}/test` | webhooks:manage | Send a `ping` event now |
| `POST /v1/webhooks/{id}/rotate-secret` | webhooks:manage | New secret; the old one keeps signing for 24 hours |
| `GET /v1/me` | any | The key's organization, mode, scopes and send-as member, for setup checks |

**Envelope objects.** Ids are UUIDs. Every object has `object` ("envelope", "recipient"…), `livemode` and timestamps in UTC ISO 8601 (XR-02). Recipient contact details are returned in full to the organization's own keys. `metadata` holds up to 20 string pairs (keys up to 40 characters, values up to 500) that SignaTrak stores and echoes in webhooks, for example the integrator's employee id.

**Test mode (D4).** A test key only sees test envelopes and a live key only live ones; each is not found to the other (as with XR-03). Test envelopes send real emails, carry a "PRUEBA — sin validez legal" watermark on every page and certificate, are sealed with a separate test certificate, never verify on /verificar, and are deleted after 30 days. Templates and webhooks are shared by both modes; a subscription chooses which modes it receives.

## Webhooks

A webhook is an HTTPS POST to the customer's URL, signed per the [Standard Webhooks spec](https://www.standardwebhooks.com/) (D7), queued in `webhook_deliveries` by a database trigger in the same transaction as the audit event, so a rolled-back change never fires one, and sent by a worker that claims due rows with `SKIP LOCKED`. (D8 named pg-boss; the delivery table gives the same at-least-once delivery and doubles as the delivery log, so no separate job is queued.)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-08-040 | An Admin manages subscriptions in Organización > Desarrolladores or by API: URL (HTTPS only, no private, loopback or link-local addresses after DNS resolution), events (or all), modes (test, live or both), status. Up to 10 per organization. | Must |
| FR-08-041 | The signing secret (`whsec_` + 32 bytes) is shown once, stored encrypted, and can be rotated; during 24 hours after rotation both secrets sign. | Must |
| FR-08-042 | Headers: `webhook-id` (the delivery's event id, stable across retries), `webhook-timestamp` (Unix seconds), `webhook-signature` (`v1,<base64 HMAC-SHA256 of id.timestamp.body>`). | Must |
| FR-08-043 | Body: `{ id, type, createdAt, livemode, data: { envelope: <same shape as GET /v1/envelopes/{id}>, recipient?: <the recipient concerned> } }`. Never a document or a signing link. | Must |
| FR-08-044 | A 2xx within 10 seconds is success. Anything else is retried at 1 min, 5 min, 30 min, 2 h, 6 h, 12 h, 24 h and 48 h (about 4 days in all). | Must |
| FR-08-045 | After 3 days with no success on any delivery, the subscription moves to `disabled` and every Admin gets an email and an in-app notice (FRD-07). Re-enabling re-queues nothing; deliveries can be replayed one by one. | Must |
| FR-08-046 | The subscription page lists the last 30 days of deliveries with event, status code, attempts, duration and a "Reenviar" button. | Should |
| FR-08-047 | Events are delivered at least once and may arrive out of order; the docs tell integrators to dedupe on `webhook-id` and re-read the envelope when order matters. | Must |

**Events.** These are the webhook columns already named in FRD-03, FRD-04 and FRD-07, plus `envelope.created` for API-created drafts and `ping`.

| Event | Source | When |
| --- | --- | --- |
| `envelope.created` | FRD-03 | Draft created (app or API) |
| `envelope.sent` | FRD-03 | Envelope sent |
| `recipient.notified` | FRD-03 | A routing group's turn starts |
| `recipient.corrected` | FRD-03 | A recipient was corrected |
| `recipient.viewed` | FRD-04 | First verified view |
| `recipient.signed` | FRD-04 | A signer finished |
| `recipient.declined` | FRD-04 | A signer declined |
| `recipient.email_bounced` | FRD-07 | A signing email bounced |
| `envelope.completed` | FRD-04, FRD-06 | Sent after sealing, so the sealed files can be downloaded when it arrives |
| `envelope.voided` | FRD-03 | Voided |
| `envelope.expired` | FRD-03 | Expired |
| `ping` | FRD-08 | Test button or `POST /webhooks/{id}/test` |

## Conventions

Every endpoint follows the same rules for versions, lists, errors, retries and limits, so integrators learn them once.

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-08-060 | **Versioning (D9).** Paths start with `/v1`. Adding an endpoint, an optional field, a response field or an event type is not breaking; integrators must ignore unknown fields. Breaking changes ship as `/v2`, with `/v1` kept for 12 months and a `Deprecation` and `Sunset` header on it. | Must |
| FR-08-061 | **Pagination.** Lists take `limit` (1–100, default 25) and `cursor`, and return `{ data, nextCursor }`. Cursors are opaque and ordered by creation time, then id. | Must |
| FR-08-062 | **Errors.** Every 4xx and 5xx is `application/problem+json` ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)) with `type`, `title`, `status`, a stable English `code`, a Spanish `detail` from `es-PA.json`, the `requestId`, and `errors: [{ path, code }]` for validation. Rule violations reuse the existing `RuleViolation` codes. | Must |
| FR-08-063 | **Not found.** Another organization's id, the other mode's id, and a private template all return 404 `notFound`, never 403 (XR-03). | Must |
| FR-08-064 | **Idempotency.** Every POST accepts `Idempotency-Key` (up to 255 characters). The first response is stored 24 hours in `idempotency_keys` with a hash of the body; a repeat returns the stored response with `Idempotent-Replayed: true`; the same key with another body gets 422 `idempotencyKeyReused`; a repeat while the first is still running gets 409. | Must |
| FR-08-065 | **Rate limits (D10).** Per key: 120 requests a minute, and 20 envelope creations or sends a minute (10 for test keys). Responses carry `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; over the limit returns 429 with `Retry-After`. Counters live in Postgres so every instance shares them. | Must |
| FR-08-066 | **Request ids.** Every response has `X-Request-Id`; it is logged with the key id, so support can find a failed call. | Must |
| FR-08-067 | **OpenAPI.** `GET /v1/openapi.json` serves the generated OpenAPI 3.1 document with only the public routes (signer, session and app-only routes are excluded). The reference page `/docs/api` renders it with Scalar, with Spanish descriptions and examples in curl and Node (D11). | Must |
| FR-08-068 | **CORS.** The public routes send no CORS headers: keys are for servers, never browsers. | Must |

## Developer guides

Written guides sit beside the generated reference under `/docs`, in Spanish, as public pages that need no sign-in. They are Markdown files in the repo, so they get reviewed in PRs like code, and a docs test fails the build when a code sample no longer matches the OpenAPI document.

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-08-069 | **Primeros pasos** (`/docs/primeros-pasos`): create a test key, list templates, create and send an envelope from a template, follow it to completion, download the sealed PDF. Every step has curl and Node examples that run as-is against a test key. | Must |
| FR-08-070 | **Webhooks** (`/docs/webhooks`): subscribing, the event list, payload shape, verifying the signature with the Standard Webhooks libraries (Node and Python examples), retries, deduping on `webhook-id`, and replaying deliveries. | Must |
| FR-08-071 | **Modo de prueba** (`/docs/modo-de-prueba`): test vs live keys, what the PRUEBA watermark means, the 30-day deletion, and how to move an integration to live. Also covers errors, idempotency and rate limits with examples of each response. | Must |
| FR-08-072 | **Cambios** (`/docs/cambios`): a dated changelog of API changes, newest first, with deprecations and their sunset dates (FR-08-060). Each PR that changes the public API adds an entry. | Should |
| FR-08-073 | The docs share one layout and side navigation (Guides, then the API reference) with the SignaTrak design system and logo files; they are linked from Organización > Desarrolladores and from the footer. | Must |

## Business rules

| ID | Rule |
| --- | --- |
| BR-08-01 | An API key acts only in its organization and mode. Every service call gets an `ApiClientActor` and is scoped by `organizationId` (XR-03). |
| BR-08-02 | API keys create envelopes only from shared templates (FR-05 `apiCreatesFromTemplate`, BR-05-01). A role key or sender-field key that the template lacks refuses the whole request and names the key (FR-05-059). |
| BR-08-03 | An API-created envelope is the send-as member's envelope in every screen, email and permission check. Its trail records the key as actor (FR-08-007). |
| BR-08-04 | Sending by API runs the same checks as the app (FR-03-041): at least one signer, every required field assigned, required sender fields filled, valid emails and phones. |
| BR-08-05 | A key never receives a signer's access token, verification code or signing link, by response or webhook. |
| BR-08-06 | Test envelopes are never legally valid, never counted as usage, never verifiable on /verificar, and are deleted with their files 30 days after creation. |
| BR-08-07 | Webhook URLs are re-checked against private address ranges on every delivery, not only when saved, to block DNS rebinding (SSRF). |
| BR-08-08 | Creating or revoking a key and creating, changing or deleting a webhook is recorded in a new `integration_events` log with the member, time and IP, shown on the Desarrolladores page. |

## Data model

One migration extends four existing tables and adds three.

| Table | Change |
| --- | --- |
| `api_keys` | Add `mode` (test, live), `send_as_user_id`, `created_by`; `secret_hash` becomes HMAC under `API_KEY_PEPPER` |
| `webhook_subscriptions` | Add `modes`, `description`, `previous_secret_encrypted`, `previous_secret_expires_at`, `failing_since`, `disabled_at`, `created_by` |
| `webhook_deliveries` (new) | id, subscriptionId, organizationId, eventId, type, payload, attempts, lastStatus, lastError, nextAttemptAt, deliveredAt. Kept 30 days. |
| `envelopes` | Add `livemode` (default true), `metadata` (jsonb), `created_by_api_key_id` |
| `idempotency_keys` | Add `api_key_id`, `method`, `path`, `locked_until` |
| `integration_events` (new) | id, organizationId, type, actorUserId, ip, payload, occurredAt. Append-only. |
| `rate_limit_buckets` (new) | key, windowStart, count. Short-lived, cleaned hourly. |

**Configuration:** `API_KEY_PEPPER` and `WEBHOOK_SECRETS_KEY` in every environment; a test seal certificate beside the existing self-issued one (FRD-06).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-08-01 | A live key with `envelopes:write` and a shared template with role `cliente` and sender field `salario` | `POST /v1/envelopes` with that role, the value and `send: true` | 201, the envelope is sent, the signer gets the email, and the trail shows the key and the send-as member |
| AC-08-02 | The same request repeated with the same `Idempotency-Key` | — | the same 201 body with `Idempotent-Replayed: true`, and one envelope exists |
| AC-08-03 | A role key `inquilino` the template lacks | `POST /v1/envelopes` | 422 naming `recipients[0].role` and no draft is created |
| AC-08-04 | A key of organization X | it reads an envelope of Y, or a private template of its own organization | 404 `notFound` (XR-03, D6) |
| AC-08-05 | A test key | it creates and completes an envelope | every page and the certificate carry the PRUEBA watermark, /verificar does not find it, and a live key gets 404 for it |
| AC-08-06 | A key without `webhooks:manage` | `POST /v1/webhooks` | 403 `insufficientScope` naming the scope |
| AC-08-07 | A revoked key | any request | 401 within one request of revocation |
| AC-08-08 | A subscription to `envelope.completed` | the last signer finishes | after sealing, one signed POST arrives whose signature verifies with the Standard Webhooks library, and the sealed PDF downloads with the same key |
| AC-08-09 | The receiver returns 500 | — | retries follow FR-08-044 with the same `webhook-id`, and after 3 days of failures the subscription is disabled and Admins are told |
| AC-08-10 | A webhook URL resolving to 10.0.0.5 or 169.254.169.254 | an Admin saves it, or DNS changes later | it is refused, and the delivery is not sent |
| AC-08-11 | A key over 120 requests in a minute | the next request | 429 with `Retry-After` and `RateLimit-*` headers |
| AC-08-12 | The OpenAPI document | `GET /v1/openapi.json` | it lists the FRD-08 routes and none of the signer, session or app-only routes |

## Build plan

Four stacked PRs, each green on lint, typecheck, test and build, merged in order once Joel says "merge".

1. **Keys and conventions.** Migration; `libs/server/integrations` with `ApiKeysService` and the bearer authenticator that yields `ApiClientActor`; problem+json errors, idempotency interceptor, per-key rate limits, request ids; `GET /v1/me`; the Desarrolladores page with key create, list and revoke; this spec exported to `docs/frd/FRD-08-public-api.md`.
2. **Templates and envelopes.** The template and envelope endpoints over the existing services, `metadata`, `livemode`, send-as rules; the developer guides (FR-08-069 to FR-08-073), public OpenAPI filter and `/docs/api` with Scalar; `pnpm codegen` and the regenerated `openapi.json`.
3. **Webhooks.** Subscriptions service and screens, `webhook_deliveries`, the delivery worker with Standard Webhooks signing, retries, auto-disable, SSRF guard, delivery log and replay.
4. **Test mode.** Test keys and envelopes, PRUEBA watermark and test seal, /verificar exclusion, 30-day cleanup job; docs/README.md marks FRD-08 Done.

## Open questions

- [ ] Does Panamanian counsel accept that test envelopes carry real names and emails for 30 days (Ley 81 de 2019)?
- [ ] Which Skooltrak or Peopletrak flow is the first real integration? It decides whether D12 (partner sub-accounts) moves into the MVP.
- [ ] Should the API reference also be published in English for regional partners?
- [ ] Plan-based API limits and pricing wait on the pricing doc's decisions and a billing FRD.

## References

- [Standard Webhooks specification](https://www.standardwebhooks.com/)
- [RFC 9457, Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
- [IETF draft, RateLimit header fields for HTTP](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/)
- [IETF draft, The Idempotency-Key HTTP header field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)
- [Scalar API reference](https://github.com/scalar/scalar)
- In the repo: FRD-00, FRD-03, FRD-04, FRD-05 (BR-05-01, FR-05-012, FR-05-059), FRD-06, FRD-07; `libs/server/db/src/lib/schema/integrations.ts`; `libs/server/core/src/lib/actor.ts`
