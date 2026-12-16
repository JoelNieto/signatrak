# SignaTrak MVP — FRD-04 Signing ceremony

Dec 13, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-13 (doc revision 11). The doc on claude.ai (https://claude.ai/artifact/C6dbJQdAaGVUpNMjgUfQaz) is where it is edited; re-export here when it changes. Approved 2026-12-13. The flow diagram lives in the doc.

## Summary and scope

This module covers everything a signer does, from opening the link in the email to the completion screen, on a phone first. It supplies three of the five guarantees FRD-00 requires for a simple e-signature under Ley 51 de 2008: identity, intent and consent. It follows the conventions, roles and cross-cutting requirements (XR-nn) in FRD-00, and the envelope and recipient model in FRD-03.

**In scope:** the signing link and its validity; identity check by one-time code (email by default, SMS when the sender chose it); consent to sign electronically; reviewing the documents; adopting a signature and initials; filling and signing fields; declining with a reason; the completion screen and download; members signing from inside the app (FR-03-064); recipient-driven audit events (viewed, signed, declined) and the routing hand-off to the next group.

**Out of scope here:** sealing the PDF, the certificate and the envelope `completed` artifact (FRD-06); email and SMS content and delivery (FRD-07); embedded signing in third-party apps and in-person signing (out of MVP, FRD-00); identity checks beyond a one-time code (out of MVP).

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-04-01 | Signer | open the envelope from the email on my phone without creating an account | I can sign in a minute, wherever I am |
| US-04-02 | Signer | confirm it is me with a code sent to my email or phone | nobody else can sign in my name with a forwarded link |
| US-04-03 | Signer | read the whole document before signing | I know what I am agreeing to |
| US-04-04 | Signer | be taken from one field to the next | I don't miss a signature on page 7 |
| US-04-05 | Signer | draw, type or upload my signature once and reuse it | I don't sign twelve times by hand |
| US-04-06 | Signer | decline and say why | the sender knows what to change |
| US-04-07 | Signer | download the signed document when everyone has signed | I keep my own copy |
| US-04-08 | Signer | stop and come back later with the same link | I can ask someone before I sign |
| US-04-09 | Member | sign an envelope addressed to me from inside the app | I don't need to dig for the email |
| US-04-10 | Sender | see the moment each signer views, signs or declines | I know whom to follow up with |

## Functional requirements

The signer's flow has five steps on one page: **Verificar → Aceptar → Revisar y completar → Firmar → Listo**. Nothing about the documents is shown before the identity check.

*(Flow diagram: signing ceremony · 4 steps, 3 ways out; see the doc.)*

The signer reaches the document only through the code and consent; from there they either finish or decline, and a finish hands off to the next routing group or to sealing.

### Link and access

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-04-001 | Each signer opens the envelope through their own link (`/firmar/{token}`, issued at send, FR-03-041). The link works while the signer's turn has started, they have not finished, and the envelope is Enviado or Visto. | Must |
| FR-04-002 | Before verification the page shows only the sender's name, the organization and the envelope title, and the masked destination of the code. | Must |
| FR-04-003 | A link that no longer works shows why, without document content: replaced after a correction, envelope anulado (with the sender's reason), vencido, rechazado, or already signed. An unknown token shows a generic invalid-link page. | Must |
| FR-04-004 | A member who is a signer can open the ceremony from the app ("Firmar", FR-03-064); it is the same ceremony and the same checks. | Must |

### Identity check

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-04-010 | The signer requests a 6-digit one-time code, sent to the recipient's email or, when the sender chose SMS (FR-03-014), to their phone. | Must |
| FR-04-011 | Entering the right code starts a signer session tied to that recipient and link version. The session ends after 30 minutes without activity; coming back later needs a new code. | Must |
| FR-04-012 | The first successful verification moves the signer from Enviado to Visto and writes `recipient.viewed`. | Must |
| FR-04-013 | The code field accepts paste and the phone's one-time-code autofill. | Should |

### Consent and review

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-04-020 | Before the first signature the signer must tick an unchecked box: "Acepto usar firmas electrónicas para este sobre y que tengan la misma validez que mi firma manuscrita." with a link to the full terms. Consent is recorded once per recipient per envelope. | Must |
| FR-04-021 | The sender's message (FR-03-030) is shown above the documents. | Must |
| FR-04-022 | All documents are shown in order as page images that fit the screen width, with zoom. The signer's own fields are marked on the pages; fields completed by signers who have already finished are shown read-only (FR-04-025); the fields of signers who have not finished are not shown. | Must |
| FR-04-023 | A guide shows progress ("Campo 3 de 8") and a "Siguiente" action that scrolls to the next field still to complete; required fields come first. | Must |
| FR-04-024 | Each document can be downloaded as the original PDF for reading offline. | Should |
| FR-04-025 | Fields completed by signers who have already finished appear on the pages as they will print: values, ticked Casillas, chosen Lista options, signatures, initials, and their Nombre and Fecha de firma. They are not interactive, are marked as that signer's (`sign.otherSigner`), and do not count toward this signer's progress. The original PDF (FR-04-024) stays as sent. | Must |

### Adopt a signature and fill fields

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-04-030 | The first time the signer taps a Firma or Iniciales field they adopt a signature by drawing it (touch or mouse), typing their name in one of three handwriting fonts, or uploading an image (PNG or JPG). | Must |
| FR-04-031 | Initials are adopted the same way; typed initials default to the first letters of the signer's name. | Must |
| FR-04-032 | After adoption, each further Firma or Iniciales field is signed with one tap on that field. Each tap is a separate act of intent and is recorded. | Must |
| FR-04-033 | A member signing from the app can use the signature saved in their profile (FRD-01). | Should |
| FR-04-034 | Texto fields take free text up to their max length; Casilla fields toggle; Lista fields offer their options and take the one the signer picks. Nombre and Fecha de firma are filled by the system at signing (FR-03-024) and shown as a preview. | Must |
| FR-04-035 | Each completed field is saved as the signer goes, so leaving and returning with a new code keeps the progress. | Must |
| FR-04-036 | A signer can clear a field they filled, until they finish. | Must |

### Finish or decline

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-04-040 | "Finalizar firma" becomes available once every required field is complete. Pressing it is the act of signing: the signer becomes Firmado and `recipient.signed` is written. | Must |
| FR-04-041 | Finishing is idempotent: a double tap or a retried request signs once. | Must |
| FR-04-042 | When the last signer of a routing group finishes, the next group is notified (FR-03-013). When every signer has finished, the envelope becomes Firmado and is handed to sealing (FRD-06). | Must |
| FR-04-043 | "Rechazar" is available after verification until the signer finishes. It needs a reason and a confirmation; the envelope becomes Rechazado for everyone, and the signer's filled values are discarded. | Must |
| FR-04-044 | The completion screen confirms the signature. If the envelope is complete it offers "Descargar documento firmado" once sealing is done; otherwise it says a copy will arrive by email when everyone has signed. | Must |

### Device and accessibility

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-04-050 | The ceremony works on a 360 px wide touch screen (XR-08), with touch targets of at least 44 × 44 px. | Must |
| FR-04-051 | The whole ceremony can be completed with a keyboard and a screen reader (XR-09); a typed signature is the accessible alternative to drawing. | Should |
| FR-04-052 | The page loads in under 3 s on 4G (XR-10) and does not load the sender app's code. | Should |

## Business rules and validations

| ID | Rule |
| --- | --- |
| BR-04-01 | A one-time code is 6 digits, valid for 10 minutes, and single-use. Requesting a new code invalidates the previous one. |
| BR-04-02 | A code can be requested again after 60 seconds, at most 5 times per hour per recipient. |
| BR-04-03 | After 5 wrong codes the recipient is locked out of verification for 15 minutes; the sender is not told, but the attempts are audited. |
| BR-04-04 | Codes are stored only as hashes. The code is never shown in logs, the audit trail or API responses. |
| BR-04-05 | Every signer action (fill, sign a field, finish, decline) is refused unless the session is verified, the link version is current and the envelope is Enviado or Visto. A refused action looks like the matching invalid-link page (FR-04-003). |
| BR-04-06 | A signer can only write their own fields. They see other signers' fields only as BR-04-14 allows, and other recipients' contact details are never returned to them (XR-04). |
| BR-04-07 | Before finishing, the hash of each document must equal its hash at send (FR-03-041). A mismatch blocks signing and alerts the operations team. |
| BR-04-08 | An uploaded signature image is at most 2 MB, PNG or JPG; it is converted to PNG and stored with the envelope. A drawn signature must have at least one stroke. |
| BR-04-09 | A Texto value respects the field's max length; a required Casilla must be ticked to finish; a Lista value is one of its options, and a required Lista needs one to finish. |
| BR-04-10 | A decline reason is 5 to 500 characters. It is shown to the sender and to recipients who were already notified, and kept in the audit trail. |
| BR-04-11 | Each recorded act (verification, consent, each signed field, finish, decline) stores the time (UTC), IP address and user agent (FRD-06 evidence). |
| BR-04-12 | Fecha de firma is the date the signer finishes, in America/Panama, format dd/mm/aaaa (XR-02). Nombre is the recipient's name as the sender entered it. |
| BR-04-13 | If the sender corrects, voids or the envelope expires while a signer is mid-ceremony, the next action fails with the matching page and progress is not kept. |
| BR-04-14 | Another signer's fields are shown only once that signer is Firmado. Until then nothing about them is returned, whatever the routing order, signers in the same routing group included. They never become fillable through the field API (AC-04-13). |

## Screens and UI copy

The ceremony is one page that moves through its steps; copy addresses the signer as *usted* (XR-01) and buttons start with a verb. The organization's logo appears in the header next to the SignaTrak mark (FRD-02 branding); Seal Gold appears only on the completion screen of a sealed envelope (XR-13).

| Screen | Purpose | Main actions (es-PA) |
| --- | --- | --- |
| Bienvenida | Who sent what; where the code will go | "Enviar código" |
| Verificar | Enter the code | "Verificar", "Reenviar código" |
| Aceptar | Consent to sign electronically | "Continuar" (enabled after ticking) |
| Documento | Message, pages, field guide | "Siguiente", "Finalizar firma", "Rechazar" |
| Adoptar firma | Draw, type or upload | "Dibujar", "Escribir", "Subir imagen", "Adoptar y firmar" |
| Rechazar | Reason and confirmation | "Rechazar sobre", "Volver" |
| Listo | Confirmation, download when sealed | "Descargar documento firmado" |
| Enlace no disponible | Why the link no longer works | none, or "Descargar" when already signed and sealed |

Key messages:

| Key | Text |
| --- | --- |
| `sign.welcome` | {remitente} de {organizacion} le envió «{titulo}» para firmar. |
| `sign.codeSent` | Le enviamos un código de 6 dígitos a {destino}. |
| `sign.codeInvalid` | El código no es correcto. Le quedan {n} intentos. |
| `sign.codeExpired` | El código venció. Pida uno nuevo. |
| `sign.locked` | Demasiados intentos. Inténtelo de nuevo en 15 minutos. |
| `sign.consent` | Acepto usar firmas electrónicas para este sobre y que tengan la misma validez que mi firma manuscrita. |
| `sign.progress` | Campo {actual} de {total} |
| `sign.ready` | Completó todos los campos. Revise y pulse «Finalizar firma». |
| `sign.declineReason` | Motivo del rechazo (lo verá el remitente) |
| `sign.declineConfirm` | ¿Rechazar este sobre? Nadie podrá firmarlo después. |
| `sign.done` | Listo. Su firma quedó registrada. |
| `sign.doneWaiting` | Le enviaremos una copia por correo cuando todos firmen. |
| `sign.link.replaced` | Este enlace ya no es válido. Revise su correo: le enviamos uno nuevo. |
| `sign.link.voided` | {remitente} anuló este sobre: «{motivo}». |
| `sign.link.expired` | Este sobre venció el {fecha}. Si aún necesita firmarlo, contacte a {remitente}. |
| `sign.link.declined` | Este sobre fue rechazado y ya no se puede firmar. |
| `sign.link.signed` | Usted ya firmó este sobre. |
| `sign.link.invalid` | Este enlace no es válido. |
| `sign.otherSigner` | Completado por {nombre} |

## Data touched

This FRD reads Envelope, Document and Recipient and writes Recipient status and Field values (FRD-03). It adds four entities:

| Entity | Fields |
| --- | --- |
| VerificationCode | id, recipientId, channel (email, sms), codeHash, expiresAt, attempts, consumedAt, createdAt |
| SignerSession | id, recipientId, tokenVersion, verifiedAt, lastActivityAt, endedAt, ip, userAgent |
| Consent | id, recipientId, textVersion, acceptedAt, ip, userAgent |
| AdoptedSignature | id, recipientId, kind (signature, initials), method (draw, type, upload), font, storageKey, createdAt |

Recipient gains `verificationLockedUntil`. Field `value` and `filledAt` (FRD-03) are written here; a Firma or Iniciales value references the AdoptedSignature used.

## Audit events and notifications

Every event below goes to the envelope's audit trail (XR-05, FRD-06) with time, IP and user agent (BR-04-11).

| Event | Trigger | Notification (FRD-07) | Webhook (FRD-08) |
| --- | --- | --- | --- |
| `recipient.code_sent` | FR-04-010 (channel, masked destination) | The code by email or SMS | — |
| `recipient.code_failed` | Wrong code | — | — |
| `recipient.verification_locked` | BR-04-03 | — | — |
| `recipient.viewed` | First verification (FR-04-012) | — | `recipient.viewed` |
| `recipient.consented` | FR-04-020 (consent text version) | — | — |
| `field.signed` | Each Firma or Iniciales tap (FR-04-032) | — | — |
| `recipient.signed` | FR-04-040 (document hashes checked) | Notice to sender | `recipient.signed` |
| `recipient.declined` | FR-04-043 (with reason) | Notice to sender and notified recipients | `recipient.declined` |
| `envelope.completed` | Last signer finishes (FR-04-042) | Completed copy to all recipients after sealing (FRD-06) | `envelope.completed` |

The next routing group's `recipient.notified` (FRD-03) follows `recipient.signed` when a group finishes.

## API surface

The ceremony uses REST only, per `tech-stack.md`: a small token-scoped surface with no GraphQL client on the signer page. The link token identifies the recipient; after verification an HttpOnly, Secure, SameSite=Strict session cookie scoped to `/v1/signing/{token}` authorizes the rest.

| Method and path | Purpose | Needs session |
| --- | --- | --- |
| `GET /v1/signing/{token}` | Link status and the pre-verification summary (FR-04-002, FR-04-003) | No |
| `POST /v1/signing/{token}/code` | Send a code (FR-04-010) | No |
| `POST /v1/signing/{token}/verify` | Check the code, start the session | No |
| `POST /v1/signing/{token}/consent` | Record consent | Yes |
| `GET /v1/signing/{token}/envelope` | Message, documents, pages, own fields, the fields of signers who already finished (FR-04-025), and progress | Yes |
| `GET /v1/signing/{token}/documents/{id}/pages/{n}` | Page image (signed URL redirect) | Yes |
| `GET /v1/signing/{token}/documents/{id}/original` | Original PDF (FR-04-024) | Yes |
| `PUT /v1/signing/{token}/signatures/{kind}` | Adopt a signature or initials | Yes |
| `PUT /v1/signing/{token}/fields/{fieldId}` | Fill or sign one field; `DELETE` clears it | Yes |
| `POST /v1/signing/{token}/finish` | Finish signing, with an idempotency key | Yes |
| `POST /v1/signing/{token}/decline` | Decline with a reason | Yes |
| `GET /v1/signing/{token}/download` | Sealed PDF once complete (FRD-06) | Yes |

Sender-side live status uses the existing `envelopeUpdated` subscription (FR-03-051), published on each event above.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-04-01 | A signer opens their link on a 360 px phone | the page loads | they see sender, organization and title only, and "Enviar código"; no page image or field is fetched |
| AC-04-02 | A signer requested a code | they enter it within 10 minutes | the session starts, the signer becomes Visto and `recipient.viewed` is written once |
| AC-04-03 | A signer entered 5 wrong codes | they try a 6th | it is refused with `sign.locked` for 15 minutes and `recipient.verification_locked` is written |
| AC-04-04 | A verified signer has not ticked consent | they try to sign a field | the action is refused; after ticking, it works and `recipient.consented` is written once |
| AC-04-05 | A signer with 3 Firma fields | they adopt a typed signature on the first | the other two each need one tap, and three `field.signed` events exist |
| AC-04-06 | Two required fields are empty | the signer looks for "Finalizar firma" | it is disabled and "Siguiente" scrolls to the first empty field |
| AC-04-07 | A signer filled 2 of 4 fields and left | they reopen the link and verify again | the 2 values are still there |
| AC-04-08 | All required fields are done | the signer double-taps "Finalizar firma" | exactly one `recipient.signed` exists and Nombre and Fecha de firma hold the name and today's Panama date |
| AC-04-09 | Routing on, A=1, B=2 | A finishes | B is notified and A sees `sign.doneWaiting` |
| AC-04-10 | The last pending signer | they finish | the envelope becomes Firmado, `envelope.completed` is written and sealing starts |
| AC-04-11 | A verified signer | they decline with "El monto es incorrecto" | the envelope becomes Rechazado, the sender is notified with the reason, and other links show `sign.link.declined` |
| AC-04-12 | The sender corrects signer B while B is on the Documento screen | B taps a field | it is refused and B sees `sign.link.replaced` |
| AC-04-13 | Signer A is verified | A calls the field API with signer B's field id | it is refused as not found, and nothing about B's field is returned |
| AC-04-14 | A document's stored hash differs from its hash at send | the signer presses "Finalizar firma" | signing is blocked and no `recipient.signed` is written |
| AC-04-15 | A keyboard-only user with a screen reader | they go through the ceremony with a typed signature | they can verify, consent, fill, sign and finish without a mouse |
| AC-04-16 | A required Lista with options Tiempo completo and Medio tiempo | the signer picks Medio tiempo, then the API is sent a value that is not an option | the first is saved and counts toward finishing; the second is refused and the saved value stays |
| AC-04-17 | Routing is on; signer A (order 1) wrote «Gerente» in Cargo and signed | signer B (order 2) opens Documento | B sees «Gerente» and A's signature in place, marked «Completado por A», and cannot fill or clear them; B's progress counts only B's fields |
| AC-04-18 | Routing is off; signer A has filled Cargo but not finished | signer B opens Documento | nothing of A's fields is shown or returned; once A finishes, B sees them on the next load |

## Decisions

The open questions were settled on Dec 13, 2026, with the proposed answers:

- [x] **Members signing from the app (FR-04-004):** a logged-in member skips the email code, since login already proves the email. SMS verification is still required.
- [x] **Other signers' signatures (FR-04-022):** amended 2026-12-15: shown read-only once that signer has finished, as in DocuSign, ShareFile and Acrobat Sign; signers who have not finished stay hidden. Alternative: a per-document visibility setting, like Acrobat Sign's Limited Document Visibility, left for when a client asks.
- [x] **Code limits (BR-04-01 to BR-04-03):** kept as written: valid 10 minutes, 5 tries, 15-minute lockout, 5 sends per hour.
- [x] **Session length (FR-04-011):** 30 minutes without activity. Reading pages and filling fields count as activity.
- [ ] **Consent wording (`sign.consent`) and the full terms:** use the wording as written for now; it still needs review by Panamanian counsel before launch.
- [x] **Delegation:** not in the MVP; the sender corrects the recipient instead.
- [x] **Decline attachments:** text only.
- [x] **Download after completion:** for as long as the envelope is retained (XR-14), with a new code each time.
- [ ] **Signer Lista (amendment, 2026-12-15):** signers get the Lista field (FR-03-020, FR-03-023, FR-04-034, BR-04-09), with the same option rules as a sender Lista. It prints as the chosen option, like Texto. Alternative: keep Lista for sender fields only and use Casillas for choices. Fecha and Número stay sender-only.
