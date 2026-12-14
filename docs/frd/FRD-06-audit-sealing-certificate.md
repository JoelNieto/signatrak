# SignaTrak MVP — FRD-06 Audit trail, sealing and certificate

Dec 13, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-14 (doc revision 26). The doc on claude.ai (https://claude.ai/artifact/5LgfPzzL62HJQDsEfRLX9j) is where it is edited; re-export here when it changes. Approved 2026-12-13.

## Summary and scope

This module turns a completed envelope into proof that a third party can check: a sealed PDF, a certificate of completion and a public verification page, all backed by a tamper-evident audit trail. It supplies the last two of the five guarantees FRD-00 requires under Ley 51 de 2008: integrity and evidence. It follows the conventions, roles and cross-cutting requirements (XR-nn) in FRD-00, the envelope model in FRD-03 and the signer evidence recorded in FRD-04.

**In scope:** the audit trail as a hash chain (append-only, per envelope) and how members read it; document hashes at send and at completion; flattening signed field values into the PDF; the platform seal (PAdES) on the sealed PDF and the certificate; the certificate of completion; the sealing job, its retries and alerts; downloads of the sealed PDF and certificate by members and signers; the public verification page; retention rules for completed envelopes.

**Out of scope here:** the events themselves that FRD-03 and FRD-04 emit (only their storage and display are here); emails that carry the completed copy (FRD-07); webhooks (FRD-08); qualified e-signature and long-term validation (PAdES B-LT/B-LTA), which are deferred past the MVP; choosing the retention period, which counsel defines (XR-14).

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-06-01 | Sender | download one sealed PDF and a certificate once everyone signs | I can file the signed contract and prove how it was signed |
| US-06-02 | Signer | download the signed copy from my link | I keep my own proof without an account |
| US-06-03 | Sender or admin | see every event on an envelope, in order, with time, IP and device | I can answer "who did what, when" in a dispute |
| US-06-04 | Third party (bank, court, counterparty) | check a SignaTrak PDF or its verification code on a public page | I know it was completed on SignaTrak and has not changed since |
| US-06-05 | Anyone opening the PDF in Adobe Reader | see a valid platform seal | I can tell at a glance the file was not edited after sealing |
| US-06-06 | Operations team | be alerted when sealing fails | no completed envelope stays unsealed |
| US-06-07 | Admin | know that deleting an envelope never deletes the evidence of a completed one | the organization meets its retention duty (XR-14) |

## Functional requirements

Sealing runs as a background job after the last signer finishes (FR-04-042): the envelope is Firmado at once, and the sealed files follow, usually within a minute.

### Audit trail

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-06-001 | Every audit event is stored with its type, actor, time (UTC), IP, user agent, payload, the previous event's hash and its own SHA-256 hash, chained per envelope (XR-05). | Must |
| FR-06-002 | The database refuses UPDATE and DELETE on audit events for every application role; only a separate retention role can purge, and only per BR-06-10. | Must |
| FR-06-003 | Events of one envelope are written one at a time, so the chain never forks under concurrent signers. | Must |
| FR-06-004 | The envelope detail page has an "Auditoría" section listing every event, newest first, with the actor, the time in America/Panama and UTC, IP and device, and a Spanish description per type. Visible to the sender, admins and owner (XR-04). | Must |
| FR-06-005 | The chain is checked before sealing and on every verification lookup; a broken chain blocks sealing and alerts operations (BR-06-02). | Must |
| FR-06-006 | Members can export an envelope's audit trail as CSV from the Auditoría section. | Could |

### Hashes and flattening

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-06-010 | Each document's SHA-256 at send is kept (FR-03-041) and checked again before sealing (BR-06-01). | Must |
| FR-06-011 | Field values are flattened into the page content: Firma and Iniciales as the adopted image, Nombre, Fecha de firma and Texto as text, Casilla as a check mark, at the field's placed position. No form fields or annotations remain. | Must |
| FR-06-012 | All documents of the envelope are joined in their order into one PDF, followed by the certificate of completion pages, and the result is sealed once (Decisions). | Must |
| FR-06-013 | The sealed PDF's SHA-256 is the envelope's final hash; it is stored, printed nowhere inside the PDF itself, and shown on the verification page. | Must |

### Seal

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-06-020 | The platform applies a PAdES baseline signature (ETSI EN 319 142, level B-B) with the platform seal certificate, SHA-256, covering the whole file (no later incremental edits allowed: DocMDP level 1). | Must |
| FR-06-021 | The seal carries an RFC 3161 timestamp from a configured time-stamping authority (level B-T). If the TSA is unreachable after retries, the job retries later rather than sealing without it. | Should |
| FR-06-022 | The seal's signer name is "SignaTrak" and its reason is "Sellado de sobre completado"; the location is "Panamá". | Must |
| FR-06-023 | The private key never leaves the key store: in production it is held in a cloud KMS or HSM; until an AATL certificate is bought, a self-issued certificate is used in every environment and the certificate of completion says so. | Must |

### Certificate of completion

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-06-030 | The certificate is in Spanish (XR-01), A4/Letter-neutral, and lists: envelope title and ID, sender and organization, sent and completed times, each document with its page count and hash at send. | Must |
| FR-06-031 | Per signer, in routing order: name, email, verification method with masked destination, IP, device, consent text version, and the times of viewed, consented and signed (America/Panama and UTC), plus the adopted signature image. CC recipients are listed by name and email. | Must |
| FR-06-032 | The certificate includes the full event history up to `envelope.completed`, one line per event. | Must |
| FR-06-033 | The certificate shows the verification code, a QR code and the URL of the verification page. Seal Gold is used for the seal mark (XR-13). | Must |
| FR-06-034 | The certificate pages are also offered as their own PDF for download (FR-03-058). That copy is not sealed separately; its authority comes from the sealed PDF, whose verification code it shows. | Must |

### Sealing job

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-06-040 | Completing an envelope enqueues one sealing job (the `SealingQueue` port); enqueueing twice is harmless. | Must |
| FR-06-041 | The job retries with backoff (1, 5, 15, 60 minutes, then hourly) for up to 24 hours; each failure writes `envelope.seal_failed` and the third alerts operations. | Must |
| FR-06-042 | Until sealing succeeds the envelope shows "Sellando…" to members and signers, and downloads of sealed files are refused with that message. | Must |
| FR-06-043 | On success the job stores the sealed PDF and certificate, writes `envelope.sealed`, publishes the `envelopeUpdated` subscription and triggers the completed copy (FRD-07). | Must |

### Downloads and verification

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-06-050 | Members with access download the sealed PDF, the certificate, or both as a ZIP (FR-03-058) through short-lived signed URLs (XR-06). Each download writes `document.downloaded` with the part. | Must |
| FR-06-051 | A signer downloads the sealed PDF from their link after a new code (FRD-04 Decisions), for as long as the envelope is retained. | Must |
| FR-06-052 | A public page `/verificar` accepts a verification code, or a PDF the visitor picks; the PDF is hashed in the browser and only the hash is sent. | Must |
| FR-06-053 | A match shows: "Documento verificado", envelope title, organization, completed date, document names, signer names with masked emails, and whether the audit chain is intact. Nothing else is shown. | Must |
| FR-06-054 | No match, or a file that differs from the sealed PDF, shows "No encontramos este documento" with a hint that any change to the file breaks the match. | Must |
| FR-06-055 | Opening `/verificar/{code}` (the QR target) runs the lookup directly. | Must |

## Business rules and validations

| ID | Rule |
| --- | --- |
| BR-06-01 | Sealing starts only if every document's stored file still hashes to its hash at send. A mismatch stops the job, writes `envelope.seal_failed` with reason `document_changed` and alerts operations; it is not retried. |
| BR-06-02 | Sealing starts only if the envelope's audit chain verifies. A broken chain is handled like BR-06-01, with reason `audit_chain_broken`. |
| BR-06-03 | An envelope is sealed at most once. A second job for a sealed envelope ends without changes. |
| BR-06-04 | The verification code is 12 characters of Crockford base32 shown as `XXXX-XXXX-XXXX`, random (60 bits), unique, case-insensitive, and never derived from IDs. |
| BR-06-05 | The verification lookup is rate-limited to 20 requests per minute per IP. A wrong code and a missing envelope give the same answer. |
| BR-06-06 | The verification page never shows full emails, IPs, field values, the documents themselves or the audit details; signer emails are masked as in FRD-04 (`j***@correo.com`). |
| BR-06-07 | A voided, declined or expired envelope is never sealed and has no verification code. Its audit trail is kept like any other. |
| BR-06-08 | Times on the certificate are shown as dd/mm/aaaa HH:mm in America/Panama with the UTC time beside them (XR-02). |
| BR-06-09 | The seal certificate's validity is checked before each seal; within 30 days of expiry operations are alerted daily, and an expired certificate blocks sealing. |
| BR-06-10 | Deleting an envelope or an organization never deletes the audit events, sealed PDF or certificate of a completed envelope before the retention period ends (XR-14). After it, a purge removes files and events together and logs the purge outside the envelope's chain. |
| BR-06-11 | Audit payloads never hold one-time codes, session tokens, link tokens, full document contents or signature images; they hold IDs, hashes, masked destinations and reasons (BR-04-04). |

## Screens and UI copy

Members are addressed as *tú*, signers and visitors to the verification page as *usted* (XR-01). Seal Gold appears only on the sealed state, the certificate's seal mark and a verified result (XR-13).

| Screen | Who | Purpose | Main actions (es-PA) |
| --- | --- | --- | --- |
| Envelope detail, Auditoría section | Member | Full event history | "Exportar CSV" |
| Envelope detail, completed | Member | Sealing state and downloads | "Descargar documento", "Descargar certificado", "Descargar todo (ZIP)" |
| Listo / Enlace no disponible | Signer | Download once sealed (FRD-04) | "Descargar documento firmado" |
| Verificar | Anyone | Check a code or a PDF | "Verificar", "Elegir PDF" |
| Resultado | Anyone | Match or no match | "Verificar otro documento" |

Key messages:

| Key | Text |
| --- | --- |
| `seal.sealing` | Sellando… Los archivos firmados estarán listos en unos minutos. |
| `seal.sealed` | Sellado el {fecha}. |
| `seal.failed` | Estamos terminando de sellar este sobre. Te avisaremos cuando esté listo. |
| `audit.title` | Auditoría |
| `audit.chainOk` | Registro íntegro: ningún evento fue modificado. |
| `audit.chainBroken` | El registro de este sobre no coincide. Escríbenos a soporte antes de usarlo como prueba. |
| `verify.title` | Verificar un documento |
| `verify.intro` | Ingrese el código de verificación del certificado o elija el PDF firmado. El archivo no sale de su dispositivo. |
| `verify.codeLabel` | Código de verificación |
| `verify.match` | Documento verificado |
| `verify.matchDetail` | Este PDF fue completado en SignaTrak el {fecha} y no ha cambiado desde entonces. |
| `verify.noMatch` | No encontramos este documento |
| `verify.noMatchHint` | Cualquier cambio en el archivo, incluso guardarlo de nuevo, impide la coincidencia. Pida el original a quien se lo envió. |
| `verify.rateLimited` | Demasiadas consultas. Inténtelo de nuevo en un minuto. |
| `certificate.title` | Certificado de finalización |
| `certificate.testSeal` | Sello de prueba: este documento no tiene validez. |

Audit event descriptions live under `audit.event.<type>`, for example `audit.event.recipient.signed`: "{nombre} firmó el sobre."

## Data touched

This FRD reads Envelope, Document, Recipient, Field (FRD-03) and VerificationCode, Consent, AdoptedSignature (FRD-04). It completes the two tables that already exist and adds one.

| Entity | Fields | Change |
| --- | --- | --- |
| AuditEvent | id, seq, organizationId, envelopeId, type, actor, occurredAt, ip, userAgent, payload, previousHash, hash | Exists; gains the append-only trigger (FR-06-002) |
| CompletedArtifact | id, organizationId, envelopeId, sealedPdfStorageKey, certificateStorageKey, finalHash, certificateHash, verificationCode, sealCertificateFingerprint, timestampedAt, sealedAt | Exists; gains certificateHash, sealCertificateFingerprint, timestampedAt, sealedAt |
| SealingJob | id, organizationId, envelopeId, status (pending, running, done, failed), attempts, nextAttemptAt, lastError, createdAt, updatedAt | New; one per envelope |

Document gains `completedSha256`, the hash of its flattened pages before joining, printed on the certificate beside the hash at send.

## Audit events and notifications

Sealing adds two events to the envelope's chain and reuses a third, written by the `system` actor. Public verification lookups are not envelope events; they are logged in application logs only, so a third party checking a file never changes the evidence.

| Event | Trigger | Payload | Notification (FRD-07) | Webhook (FRD-08) |
| --- | --- | --- | --- | --- |
| `envelope.sealed` | FR-06-043 | finalHash, certificateHash, verificationCode, seal certificate fingerprint, timestamped | Completed copy to every recipient and the sender | `envelope.sealed` |
| `envelope.seal_failed` | FR-06-041, BR-06-01, BR-06-02 | attempt, reason | Operations alert on the 3rd failure or a non-retryable reason | — |
| `document.downloaded` | FR-06-050, FR-06-051 | part (documents, certificate, all), by member or signer | — | — |

`document.downloaded` already exists for originals (FRD-03); sealed downloads reuse it with the part. The completed-copy email that FRD-04 deferred to "after sealing" is sent on `envelope.sealed`, not on `envelope.completed`.

## API surface

Members use GraphQL in the app and REST for binary downloads; signers and the verification page use REST only (`tech-stack.md`).

| Transport | Operation | Purpose |
| --- | --- | --- |
| GraphQL | `Envelope.auditTrail` | Auditoría section: every event with actor, IP and device, for those who manage the envelope; scoped by organization (XR-03) |
| GraphQL | `Envelope.auditChainValid` | Whether the chain verifies; null for members who cannot see the trail |
| GraphQL | `Envelope.sealing { status, sealedAt, verificationCode }` | Sealing state on the detail page: `notApplicable` (not completed), `sealing`, `sealed` or `failed` |
| GraphQL | `mutation sealedDownloadUrl(envelopeId, part)` | Short-lived signed URL for the app's download buttons; audited like the REST download |
| REST | `GET /v1/envelopes/{id}/download?part=documents\|certificate\|all` | Sealed PDF, certificate or ZIP (FR-03-058); redirects to a signed URL |
| REST | `GET /v1/envelopes/{id}/audit.csv` | Audit export (FR-06-006) |
| REST | `GET /v1/signing/{token}/download` | Signer's sealed PDF (exists; now returns the file) |
| REST | `GET /v1/verify/{code}` | Public lookup by code; rate-limited (BR-06-05) |
| REST | `POST /v1/verify/hash` with `{ sha256 }` | Public lookup by the hash of a picked PDF; rate-limited |

The sealing job runs in `api-graphql` next to the existing envelope scheduler, polling `sealing_jobs` with `FOR UPDATE SKIP LOCKED`, so no new queue service is needed.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-06-01 | Any audit event | the application role runs UPDATE or DELETE on it | the database refuses it |
| AC-06-02 | Two signers in the same routing group | they finish at the same moment | the envelope's events form one chain that verifies |
| AC-06-03 | An envelope's 4th event payload is edited directly in the database | the chain is checked | it reports broken at event 4, and sealing is blocked with `audit_chain_broken` |
| AC-06-04 | The last signer finishes a 2-document envelope | the sealing job runs | one sealed PDF holds both documents in order, then the certificate; `envelope.sealed` is written once and the finalHash matches the stored file |
| AC-06-05 | A sealed PDF | it is opened in Adobe Reader with the production certificate trusted | the seal shows as valid and the document as unmodified |
| AC-06-06 | A sealed PDF | one byte is changed and it is opened again | the seal shows as invalid |
| AC-06-07 | Signed Firma, Casilla and Texto fields | the sealed PDF is opened | the values are drawn in place and no form fields or annotations remain |
| AC-06-08 | A document's stored file no longer matches its hash at send | the sealing job runs | it stops with `document_changed`, is not retried and operations are alerted |
| AC-06-09 | Storage is down | the sealing job runs | it retries on the backoff schedule, writes `envelope.seal_failed` each time and alerts on the 3rd |
| AC-06-10 | The sealing job is enqueued twice for one envelope | both run | the envelope is sealed once and has one `envelope.sealed` |
| AC-06-11 | A sealed envelope | the sender opens it | they see "Sellado el {fecha}" and the three download buttons; each download writes `document.downloaded` with its part |
| AC-06-12 | An envelope still sealing | a signer taps "Descargar documento firmado" | they see `seal.sealing` and no file |
| AC-06-13 | A visitor on `/verificar` | they pick the sealed PDF | the browser sends only its hash and the page shows `verify.match` with title, organization, date and masked signers |
| AC-06-14 | A visitor on `/verificar` | they pick the sealed PDF after re-saving it in another app | the page shows `verify.noMatch` |
| AC-06-15 | A visitor | they scan the certificate's QR code | `/verificar/{code}` opens with the result |
| AC-06-16 | One IP | it makes a 21st lookup within a minute | it is refused with `verify.rateLimited` |
| AC-06-17 | A member of organization A | they request the audit events or download of an envelope in organization B | it is refused as not found (XR-03) |
| AC-06-18 | A completed envelope | its sender deletes it in the app | its audit events, sealed PDF and certificate remain and the verification page still matches |
| AC-06-19 | The test seal certificate is in use | the certificate is generated | it shows `certificate.testSeal` on every page |

## Decisions

The open questions were settled on Dec 13, 2026, with the proposed answers; the one left open waits on counsel.

- [x] **Seal certificate (FRD-00 open question):** a self-issued certificate for now, marked as a test seal on every certificate page (AC-06-19). Buying an AATL-listed certificate is deferred until launch; budget about $400 to $850 for the first year at SSL.com list prices (certificate, Google Cloud HSM attestation, key), then about $330 to $500 a year under 1,000 seals.
- [x] **One file or one per document (FR-06-012):** one sealed PDF with all documents in order plus the certificate pages. The standalone certificate is a copy of those pages, not sealed separately, so each envelope uses one seal.
- [x] **Timestamp (FR-06-021):** seal at level B-B with the server clock while the certificate is self-issued; add an RFC 3161 timestamp (B-T) with the purchased certificate's time-stamping service. B-T is a Should, not a launch blocker.
- [ ] **What the verification page shows (FR-06-053):** title, organization, completed date, document names and signer names with masked emails. Showing the title and names helps a third party confirm it is the right contract; build it as written for now; it still needs counsel to confirm it is acceptable under Ley 81 de 2019 before launch.
- [x] **Retention (XR-14, BR-06-10):** no purge runs in the MVP. Completed envelopes and their evidence are kept until counsel sets a period; the purge job is built when that period exists.
- [x] **Where sealing runs (API surface):** inside `api-graphql` beside the existing scheduler for the MVP, moving to its own worker app only if sealing load grows.
- [x] **Completed copy and webhook timing:** the completed email and a new `envelope.sealed` webhook go out after sealing; the `envelope.completed` webhook stays at the moment the last signer finishes (FRD-04).
