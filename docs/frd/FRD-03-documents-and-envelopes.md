# SignaTrak MVP — FRD-03 Documents and envelopes

Dec 12, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-13 (doc revision 13). The doc on claude.ai (https://claude.ai/artifact/GqruLwkJLeuAnV5Ue7V8vN) is where it is edited; re-export here when it changes.

## Summary and scope

This module covers everything a sender does with an envelope, from uploading a PDF to tracking it until it ends. It follows the conventions, roles and cross-cutting requirements (XR-nn) in [FRD-00 Overview](FRD-00-overview.md).

**In scope:** PDF upload and processing; envelope creation; recipients and routing order; the field editor; message and settings (expiry, reminders); send; tracking, reminders, void, correct, resend; the envelope list, search and filters; downloading documents.

**Out of scope here:** what the signer sees (FRD-04), templates (FRD-05; this FRD only covers using a template as a starting point), sealing and the certificate (FRD-06), email content (FRD-07), REST behaviour details (FRD-08).

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-03-01 | Member | upload one or more PDFs and start an envelope | I can get them signed without printing |
| US-03-02 | Member | add signers and CC recipients and set who signs first | the document follows our internal approval order |
| US-03-03 | Member | drag signature, initials, date and text fields onto the pages for each signer | each person signs exactly where needed |
| US-03-04 | Member | add myself as a signer | I can sign my own contracts in the same flow |
| US-03-05 | Member | write a subject and message and set an expiry date | signers know what they are signing and by when |
| US-03-06 | Member | save a draft and come back later | I can prepare envelopes in several sittings |
| US-03-07 | Member | see who has viewed and signed, and when | I know whom to chase |
| US-03-08 | Member | resend or remind a pending signer | a lost email doesn't block the deal |
| US-03-09 | Member | fix a wrong signer email after sending | I don't have to start over |
| US-03-10 | Member | void an envelope with a reason | signers can no longer act on a document that changed |
| US-03-11 | Member | find envelopes by title, recipient or status | I can answer "did the client sign?" in seconds |
| US-03-12 | Admin | see all envelopes in the organization | I can cover for a colleague on leave |
| US-03-13 | Member | download the completed PDF and certificate | I can file or send them elsewhere |

## Functional requirements

The sender's flow has four steps, shown as a stepper: **Documentos → Destinatarios → Campos → Revisar y enviar**. When the draft has sender fields, a fifth step, "Datos del sobre", comes before Revisar y enviar (FR-05-060). The envelope is saved as a draft after every change.

### Upload and documents

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-03-001 | The sender can create an envelope by uploading one or more PDFs (drag-and-drop or file picker), from a template (FRD-05), or empty and add files later. | Must |
| FR-03-002 | Uploads are uploaded directly to object storage through a presigned URL; the server validates type by content (magic bytes), not extension. | Must |
| FR-03-003 | After upload the system extracts page count and page sizes, renders page images for the editor, and computes a SHA-256 hash of the original. | Must |
| FR-03-004 | Encrypted, password-protected or corrupt PDFs are rejected with a clear message. PDFs that already contain digital signatures are accepted with a warning that existing signatures will be invalidated by the seal. | Must |
| FR-03-005 | Fillable form fields (AcroForm) in the PDF are flattened on import; they are not converted to SignaTrak fields in the MVP. | Should |
| FR-03-006 | The sender can reorder, rename and remove documents while the envelope is a draft. Removing a document removes its fields. | Must |
| FR-03-007 | The envelope title defaults to the first document's file name without extension and is editable. | Must |

### Recipients and routing

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-03-010 | The sender adds recipients with name, email and type (Firmante or Copia). Phone is optional and required only if SMS verification is chosen for that signer. | Must |
| FR-03-011 | A "Firmo yo también" shortcut adds the sender as a signer with their profile data. | Must |
| FR-03-012 | Recipient name and email autocomplete from people the organization has sent to before. | Should |
| FR-03-013 | Routing order is off by default (everyone receives the request at once). When enabled, each recipient gets an order number; equal numbers act in parallel; the next group is notified only when the previous group has all signed. | Must |
| FR-03-014 | The sender chooses a verification method per signer: email code (default) or SMS code. | Must |
| FR-03-015 | CC recipients receive the completed envelope only, and never get fields. | Must |

### Field editor

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-03-020 | The editor shows the pages with a palette of field types: Firma, Iniciales, Nombre, Fecha de firma, Texto, Casilla, Lista. Fields are placed by drag-and-drop or click-to-place. | Must |
| FR-03-021 | Every field is assigned to one signer; each signer has a distinct colour, and a signer selector sets the assignee for new fields. | Must |
| FR-03-022 | Fields can be moved, resized (signature and initials keep a minimum size), duplicated, deleted and marked required or optional. Undo/redo covers the last 20 actions. | Must |
| FR-03-023 | Text fields have a label shown to the signer, an optional placeholder and a max length. Casilla fields can be required. Lista fields have a label and 2 to 20 different options, the same rules as a sender Lista (FR-05-051). | Must |
| FR-03-024 | Nombre and Fecha de firma fill automatically when the signer signs and cannot be edited by the signer. | Must |
| FR-03-025 | Field positions are stored in PDF points relative to the page, independent of zoom and screen size. | Must |
| FR-03-026 | "Agregar a todas las páginas" places a copy of an Iniciales field on every page of the document. | Should |
| FR-03-027 | The editor is supported on desktop and tablet; on phones the sender sees a message to continue on a larger screen. | Must |
| FR-03-028 | "Vista previa del PDF" in the editor (drafts and templates) gives each document as the sealed copy will print it, with a sample value in every field: the sender's values as filled, a sample signature and initials, the field's label in Texto, the first Lista option, a ticked Casilla, the signer's name and today's date. A thin dashed outline marks each field's box, so the sender can check that what prints sits where it was placed. The preview is not a signed document (BR-03-14). | Should |

### Message and settings

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-03-030 | The sender writes an email subject (defaults to "Por favor firme: {título}") and an optional message up to 1,000 characters. | Must |
| FR-03-031 | Expiry defaults to 30 days after sending (configurable per organization in FRD-02) and can be set from 1 to 120 days. | Must |
| FR-03-032 | Automatic reminders are on by default: first after 3 days, then every 3 days, until signed or expired. The sender can turn them off or change the interval. | Must |
| FR-03-033 | A "Revisar y enviar" summary shows documents, recipients in order, field count per signer, message, expiry and reminders before sending. | Must |

### Send

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-03-040 | Sending is blocked until every signer has at least one Firma field and every required setting is valid; the blocking issues are listed with links to fix them. | Must |
| FR-03-041 | On send the system locks the documents and fields, records the hash of each document at send, issues a unique access token per recipient and notifies the first routing group (FRD-07). | Must |
| FR-03-042 | Sending is idempotent: a double click or retried request sends once. | Must |

### Manage after sending

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-03-050 | The envelope detail page shows status, a per-recipient timeline (enviado, visto, firmado or rechazado, with dates) and the audit trail summary. | Must |
| FR-03-051 | Status updates live while the page is open (subscription). | Should |
| FR-03-052 | The sender can send a manual reminder to any pending recipient whose turn it is, at most once per hour per recipient. | Must |
| FR-03-053 | The sender can correct a pending recipient's name, email or phone. The old link is revoked, a new one is sent, and the change is audited. Signed recipients cannot be changed. | Must |
| FR-03-054 | The sender can extend the expiry date of a pending envelope. | Should |
| FR-03-055 | The sender can void a pending envelope with a required reason; all links stop working and pending recipients are notified. | Must |
| FR-03-056 | The sender can duplicate any envelope as a new draft with the same documents, recipients and fields. | Should |
| FR-03-057 | Draft envelopes can be deleted; sent envelopes cannot be deleted, only voided. | Must |
| FR-03-058 | Completed envelopes offer downloads of the sealed PDF, the certificate of completion, or both as a ZIP (FRD-06). | Must |

### Envelope list

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-03-060 | The home screen lists envelopes with title, recipients, status badge, last activity and sender, newest first, paginated. | Must |
| FR-03-061 | Quick filters: Requieren mi firma, Esperando a otros, Completados, Borradores, Vencidos o rechazados. | Must |
| FR-03-062 | Search by title, recipient name or email; filter by status, date range and sender (sender filter for Admins only). | Must |
| FR-03-063 | Members see envelopes they sent or are a recipient of; Admins and Owners see all envelopes in the organization. | Must |
| FR-03-064 | Envelopes that require the logged-in member's signature show a "Firmar" action that opens the signing ceremony (FRD-04). | Must |

## Business rules and validations

| ID | Rule |
| --- | --- |
| BR-03-01 | Limits from XR-12 apply: max 25 MB and 200 pages per PDF, 10 documents and 20 recipients per envelope. |
| BR-03-02 | Only PDF files are accepted (Word and images are out of MVP scope; see FRD-00). |
| BR-03-03 | An envelope needs at least one document and one Firmante to be sent. |
| BR-03-04 | Every Firmante must have at least one Firma field. A Firmante with only optional fields cannot be sent. |
| BR-03-05 | The same email cannot appear twice as Firmante in one envelope. The same person may be both Firmante and Copia only if the sender confirms. |
| BR-03-06 | Email addresses are validated for format and normalized to lower case. Phone numbers are stored in E.164; Panama (+507) is the default country code. |
| BR-03-07 | Documents and fields are immutable after send. Changing them requires voiding and sending a new envelope (Duplicar helps). |
| BR-03-08 | Correcting a recipient (FR-03-053) is allowed only while that recipient is Pendiente, Enviado or Visto. |
| BR-03-09 | Automatic and manual reminders go only to recipients whose routing turn has started and who have not finished. |
| BR-03-10 | An envelope expires at 23:59 America/Panama on its expiry date if any Firmante has not signed. |
| BR-03-11 | Void requires a reason of 5 to 500 characters; the reason is shown to recipients and kept in the audit trail. |
| BR-03-12 | Drafts untouched for 90 days are deleted with their files after an in-app warning 7 days before. |
| BR-03-13 | When a member leaves the organization, their envelopes stay in the organization and can be reassigned by an Admin (FRD-02). |
| BR-03-14 | A PDF preview (FR-03-028) is made on request and never stored. Every page carries «Vista previa: sin validez»; it has no seal and no certificate. It is available only to members who can edit the draft or template, and only before sending. |

## Screens and UI copy

Screens follow the SignaTrak design system. Copy addresses the sender as *tú* (XR-01); buttons start with a verb.

| Screen | Purpose | Main actions (es-PA) |
| --- | --- | --- |
| Inicio / Sobres | Envelope list, quick filters, search | "Nuevo sobre", "Firmar", "Buscar sobres" |
| Nuevo sobre — Documentos | Upload and order PDFs | "Subir PDF", "Usar plantilla", "Continuar" |
| Destinatarios | Add recipients, routing, verification | "Agregar destinatario", "Firmo yo también", "Definir orden de firma" |
| Campos | Field editor | "Firma", "Iniciales", "Nombre", "Fecha de firma", "Texto", "Casilla" |
| Revisar y enviar | Summary, message, settings | "Enviar sobre", "Guardar borrador" |
| Detalle del sobre | Status, timeline, actions | "Recordar", "Corregir destinatario", "Anular sobre", "Duplicar", "Descargar" |

Key messages:

| Key | Text |
| --- | --- |
| `upload.invalidType` | Solo puedes subir archivos PDF. |
| `upload.encrypted` | Este PDF está protegido con contraseña. Quita la protección y vuelve a subirlo. |
| `upload.tooLarge` | El archivo supera los 25 MB o las 200 páginas permitidas. |
| `upload.hasSignatures` | Este PDF ya tiene firmas digitales. Al completar el sobre dejarán de ser válidas. |
| `send.missingSignature` | {nombre} necesita al menos un campo de Firma. |
| `send.success` | Listo. Enviamos el sobre a {n} destinatario(s). |
| `void.confirm` | ¿Anular este sobre? Los destinatarios ya no podrán firmarlo. Esta acción no se puede deshacer. |
| `void.reasonLabel` | Motivo de la anulación (lo verán los destinatarios) |
| `remind.tooSoon` | Ya enviaste un recordatorio a {nombre} hace menos de una hora. |
| `editor.phoneOnly` | Para preparar documentos, usa una computadora o tableta. |
| `editor.flatPreview` | Vista previa del PDF |
| `editor.flatPreviewMark` | Vista previa: sin validez |
| `draft.saved` | Borrador guardado |

## States and transitions

Envelope states and their lifecycle are defined in FRD-00. Each Firmante also has its own status, and the envelope's status is derived from them: Visto once any signer has viewed, Firmado once all have signed, Rechazado as soon as one declines.

```mermaid
---
title: A signer moves from pending to signed, or declines and ends the envelope
---
stateDiagram-v2
    direction LR
    Pendiente: Pendiente (waiting for turn)
    Enviado: Enviado (link delivered)
    Visto: Visto (opened, verified)
    Firmado: Firmado (signed)
    Rechazado: Rechazado (declined, envelope ends)
    [*] --> Pendiente
    Pendiente --> Enviado: su turno
    Enviado --> Visto: abre
    Visto --> Firmado: firma
    Enviado --> Rechazado: rechaza
    Visto --> Rechazado: rechaza
    Visto --> Enviado: sender corrects, new link
    Firmado --> [*]
    Rechazado --> [*]
```

With routing off, every signer starts at Enviado. A correction (FR-03-053) returns a signer to Enviado with a new link. Copia recipients have no status until the envelope completes.

What the sender can do depends on the envelope status:

| Action | Borrador | Enviado / Visto | Firmado | Rechazado / Vencido / Anulado |
| --- | --- | --- | --- | --- |
| Edit documents, recipients, fields | Yes | No | No | No |
| Delete | Yes | No | No | No |
| Send | Yes | — | — | — |
| Remind | — | Yes | — | — |
| Correct recipient | — | Yes (not signed) | — | — |
| Extend expiry | — | Yes | — | — |
| Void | — | Yes | No | — |
| Duplicate | Yes | Yes | Yes | Yes |
| Download | Originals | Originals | Sealed PDF + certificate | Originals + audit trail |

## Data touched

This FRD owns Envelope, Document, Recipient and Field (entity list in FRD-00). Fields added here:

| Entity | Fields |
| --- | --- |
| Envelope | id, organizationId, senderId, title, subject, message, status, routingEnabled, expiresAt, reminderEnabled, reminderIntervalDays, sentAt, completedAt, voidedAt, voidReason, sourceTemplateId, createdAt, updatedAt |
| Document | id, envelopeId, name, order, storageKey, pageCount, pages (width/height in points per page), originalHash, hashAtSend, hasExistingSignatures |
| Recipient | id, envelopeId, type (signer, cc), name, email, phone, routingOrder, verificationMethod (email, sms), status (pending, sent, viewed, signed, declined), accessTokenHash, tokenVersion, sentAt, viewedAt, signedAt, declinedAt, declineReason, lastReminderAt, colour |
| Field | id, envelopeId, documentId, recipientId, type (signature, initials, name, date\_signed, text, checkbox), page, x, y, width, height (PDF points), required, label, placeholder, maxLength, value, filledAt |

Access tokens are stored only as hashes; correcting a recipient increments tokenVersion so old links fail.

## Audit events and notifications

Every event below is written to the envelope's audit trail (XR-05, FRD-06). Draft edits are not audited individually; the audit trail starts at send.

| Event | Trigger | Notification (FRD-07) | Webhook (FRD-08) |
| --- | --- | --- | --- |
| `envelope.created` | Envelope created | — | — |
| `envelope.sent` | FR-03-041 | Signing request to first routing group | `envelope.sent` |
| `recipient.notified` | A routing group's turn starts | Signing request to that group | `recipient.notified` |
| `recipient.reminded` | Automatic or manual reminder | Reminder email/SMS | — |
| `recipient.corrected` | FR-03-053 (old and new values) | New request to corrected recipient; notice to old email | `recipient.corrected` |
| `envelope.expiry_extended` | FR-03-054 | — | — |
| `envelope.expiring_soon` | 2 days before expiry | Reminder to pending signers; notice to sender | — |
| `envelope.expired` | BR-03-10 | Notice to sender and pending signers | `envelope.expired` |
| `envelope.voided` | FR-03-055 (with reason) | Notice to all recipients who were notified | `envelope.voided` |
| `document.downloaded` | Any download of documents or certificate | — | — |

Recipient-driven events (viewed, signed, declined, completed) are specified in FRD-04 and FRD-06.

## API surface

The Angular app uses GraphQL for envelope data and REST for file transfer, per `tech-stack.md`. The public REST API mirrors these operations and is detailed in FRD-08.

**GraphQL (app):**

| Kind | Operation |
| --- | --- |
| Query | `envelopes(filter, search, page)`, `envelope(id)`, `recipientSuggestions(query)` |
| Mutation | `createEnvelope`, `updateEnvelope`, `deleteDraft`, `reorderDocuments`, `removeDocument` |
| Mutation | `addRecipient`, `updateRecipient`, `removeRecipient`, `setRoutingEnabled` |
| Mutation | `upsertFields(envelopeId, fields[])` (batch save from the editor), `deleteFields` |
| Mutation | `sendEnvelope(id, idempotencyKey)`, `remindRecipient`, `correctRecipient`, `extendExpiry`, `voidEnvelope(id, reason)`, `duplicateEnvelope` |
| Subscription | `envelopeUpdated(id)`, `envelopeListUpdated` |

**REST (app and public):**

| Method and path | Purpose |
| --- | --- |
| `POST /v1/uploads` | Get a presigned upload URL for a PDF |
| `POST /v1/envelopes/{id}/documents` | Register an uploaded file as a document; starts processing |
| `GET /v1/documents/{id}/pages/{n}` | Page image for the editor (signed URL redirect) |
| `GET /v1/envelopes/{id}/documents/{documentId}/preview` | PDF preview with sample values and outlines (FR-03-028); drafts only. Templates use `GET /v1/templates/{id}/documents/{documentId}/preview` |
| `GET /v1/envelopes/{id}/download?part=documents\|certificate\|all` | Download completed files (FRD-06) |

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-03-01 | A member on Nuevo sobre | they drop a 3-page unencrypted PDF | the document appears with 3 page thumbnails, a stored hash, and the title set to the file name |
| AC-03-02 | A member on Nuevo sobre | they drop a password-protected PDF | it is rejected and "Este PDF está protegido con contraseña…" is shown |
| AC-03-03 | A draft with two signers, one with no Firma field | the member clicks "Enviar sobre" | sending is blocked and "{nombre} necesita al menos un campo de Firma." links to the editor |
| AC-03-04 | A valid draft | the member double-clicks "Enviar sobre" | exactly one `envelope.sent` event exists and each signer receives one email |
| AC-03-05 | Routing on, A=1 and B=2 | the envelope is sent | only A is notified; B is notified after A signs |
| AC-03-06 | Routing on, A=1, B=1, C=2 | A signs | C is not notified until B also signs |
| AC-03-07 | A sent envelope | the member opens a field or document | nothing is editable; "Duplicar" is offered instead |
| AC-03-08 | Signer B is Visto | the member corrects B's email | B's old link shows an invalid-link page, the new email gets a request, and `recipient.corrected` holds both values |
| AC-03-09 | Signer A has signed | the member tries to correct A | the action is not available |
| AC-03-10 | A reminder was sent to B 20 minutes ago | the member clicks "Recordar" for B | it is refused with `remind.tooSoon` |
| AC-03-11 | A sent envelope | the member voids it with reason "Cambio de precio" | links stop working, recipients are notified with the reason, and status is Anulado |
| AC-03-12 | Expiry date is today and one signer is pending | the clock passes 23:59 America/Panama | status becomes Vencido and sender and pending signers are notified |
| AC-03-13 | Member M in org X | M searches for an envelope sent by another member they are not on | it does not appear; for an Admin of X it does |
| AC-03-14 | Envelope in org Y | a member of org X requests it by ID through GraphQL or REST | the response is not found (XR-03) |
| AC-03-15 | A field placed at the bottom-right of page 2 | the editor is viewed at 50% and 150% zoom and on a tablet | the field sits at the same spot on the page |
| AC-03-16 | A draft with a Firma at the bottom-right of page 2 and a Texto «Cargo» | the member opens "Vista previa del PDF" | the PDF shows a sample signature and «Cargo» inside dashed outlines at the spots they hold in the editor, every page carries «Vista previa: sin validez», and nothing is stored |

## Open questions

- [ ] Should a sender be able to add a signer after sending (without voiding)? Proposed: no for MVP.
- [ ] Default expiry (30 days) and reminder cadence (every 3 days): confirm with pilot customers.
- [ ] Should fillable PDF form fields be converted into SignaTrak fields instead of flattened (FR-03-005)?
- [ ] Is draft auto-deletion after 90 days (BR-03-12) acceptable, or should drafts be kept indefinitely?
- [ ] Should the sender be able to attach a private note per recipient (for example, "firma en la página 4")?
- [ ] Colour for the Anulado status badge (carried over from FRD-00).
