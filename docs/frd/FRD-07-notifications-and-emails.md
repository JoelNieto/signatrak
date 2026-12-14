# SignaTrak MVP — FRD-07 Notifications and emails

Dec 14, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-14 (doc revision 17). The doc on claude.ai (https://claude.ai/artifact/W9t925RMzCjdoYSthfsQcT) is where it is edited; re-export here when it changes. Approved 2026-12-14.

## Summary and scope

FRD-07 turns the ten kinds of envelope notification that today only reach the server log into real emails (and SMS codes). They go out in HTML and plain text, carry the organization's logo and colour (FR-02-030, FR-02-031), and are tracked until the mail server accepts or bounces them. Every envelope service already queues an `EnvelopeNotification` after its transaction commits; this FRD gives that queue a durable outbox, a renderer, a delivery path and a status the sender can see.

**In scope:** the catalogue of envelope emails and their Spanish copy (signers as usted, members as tú); one shared HTML layout for envelope and account emails; organization branding in signer emails; a notifications outbox with retries; delivery through Resend in deployed environments and Mailpit locally (FRD-01 Decisions); delivery status from Resend webhooks, with bounces shown to the sender; the completed copy with the sealed PDF (FR-06-043); one-time codes by SMS; a notification bell in the app; per-member email preferences.

**Out of scope here:** when each notification fires (FRD-03, FRD-04, FRD-06 already define the triggers); webhooks to customer systems (FRD-08); marketing or newsletter email; WhatsApp delivery; languages other than Spanish (XR-01); push notifications on phones.

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-07-01 | Signer | get a clear email that says who sent what and why | I trust it enough to open the link |
| US-07-02 | Signer | see the firm's logo and colour in the email | I know it is really from my notary or lawyer |
| US-07-03 | Signer | receive my copy of the signed document by email | I keep it without creating an account |
| US-07-04 | Signer | receive my code by SMS when the sender chose it | I can sign when I can't reach my inbox |
| US-07-05 | Member | know when a signer's email bounced | I fix the address instead of waiting days |
| US-07-06 | Member | be told when someone signs, declines or finishes | I don't have to keep checking the list |
| US-07-07 | Member | turn off emails I don't need | my inbox only holds what I act on |
| US-07-08 | Member | reply to a signer by answering their email | questions reach me, not a no-reply box |
| US-07-09 | Operator | have every email retried after a provider outage | no signing request is silently lost |

## Functional requirements

### Outbox and delivery

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-07-001 | Every notification is written to a `notifications` outbox in the same transaction as the change that caused it. Nothing is sent if that transaction rolls back. | Must |
| FR-07-002 | A pg-boss worker sends each queued notification within 30 seconds and is safe to run on several instances (pg-boss fetches jobs with SKIP LOCKED). The job only carries the notification id. | Must |
| FR-07-003 | A failed send is retried up to 6 times with exponential backoff from 1 minute up to 2 hours (pg-boss retryLimit 6, retryDelay 60, retryBackoff, retryDelayMax 7200). After the last try the job goes to a dead-letter queue, the notification is marked failed and operations are alerted. | Must |
| FR-07-004 | A provider refusal that will never succeed (invalid address, suppressed address) is not retried; it is marked failed at once and treated like a bounce (FR-07-021). | Must |
| FR-07-005 | Each send carries an idempotency key built from the notification id, so a retry after a timeout never delivers the same email twice. | Must |
| FR-07-006 | Deployed environments send through Resend; local development sends to Mailpit when `MAILPIT_URL` is set, otherwise to the log (FRD-01 Decisions). The log never shows signing links or codes in production (BR-04-04). | Must |

### Rendering

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-07-010 | Every email has an HTML part and a plain-text part with the same content. All copy comes from `es-PA.json` (XR-01). | Must |
| FR-07-011 | Signer emails show the organization's logo (at most 200 × 80 px) and a header bar in its brand colour; without them they show the SignaTrak logo and the default header (FR-02-030, FR-02-031). | Must |
| FR-07-012 | Member and account emails use the SignaTrak layout without organization branding. | Must |
| FR-07-013 | Emails that ask the signer to act have one primary button. The same link is printed below it as text for clients that hide buttons. | Must |
| FR-07-014 | The sender's optional message (FR-03-030) is shown as plain text, escaped, with line breaks kept. No HTML or links from the sender are rendered as markup. | Must |
| FR-07-015 | Every signer email ends with a footer that names the organization and sender, says the email was sent through SignaTrak, and how to report an email they didn't expect. | Must |
| FR-07-016 | The renderer has a preview page in development (`/dev/correos`) that lists every kind with sample data, in HTML and text. | Should |

### Sender identity

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-07-017 | Envelope emails come from `{Remitente} vía SignaTrak <notificaciones@…>` and set Reply-To to the sender's address, so a signer's reply reaches the sender (US-07-08). | Must |
| FR-07-018 | Account and organization emails (FRD-01, FRD-02) come from `SignaTrak <no-reply@…>` with no Reply-To. | Must |

### Delivery status

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-07-020 | A Resend webhook endpoint updates each notification's status: sent, delivered, delayed, bounced, complained or failed. It verifies the webhook signature and ignores repeats of the same event. | Must |
| FR-07-021 | When a signing request, reminder or code to a signer bounces, the envelope detail shows "Correo rebotado" on that recipient with the "Corregir" action (FR-03-053), and the sender gets an email and an in-app notification. | Must |
| FR-07-022 | The recipient list on the envelope detail shows the latest delivery status of each recipient's last request: Enviado, Entregado, Rebotado. | Should |
| FR-07-023 | Opens and clicks are not tracked. No tracking pixels or rewritten links are used. | Must |

### Completed copy

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-07-030 | On `envelope.sealed` every recipient and the sender gets the completed email (FR-06-043). The sealed PDF with its certificate is attached when it is 10 MB or smaller; otherwise the email carries a download link instead. | Must |
| FR-07-031 | A signer's download link in the completed email works for 30 days and serves the sealed PDF through a short-lived signed URL (FR-06-051). | Must |

### SMS

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-07-040 | When the sender chose SMS for a signer (FR-03-014), the one-time code goes by SMS through the SMS provider, as one segment of at most 160 GSM characters. | Should |
| FR-07-041 | When no SMS provider is configured, the SMS option is hidden in the envelope editor and a signer can only verify by email. | Must |
| FR-07-042 | SMS carries only the code, never the signing link. | Must |

### In-app notifications and preferences

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-07-050 | A bell in the app header shows the member's unread notifications: signed, declined, completed, bounced, expiring soon and expired, each linking to its envelope. The count updates live. | Should |
| FR-07-051 | Opening the list marks the shown items read; "Marcar todo como leído" clears the count. Items older than 90 days are removed. | Should |
| FR-07-052 | In "Perfil > Notificaciones" a member can turn off the emails for: a recipient signed, the envelope completed, and expiring soon. Bounces, declines, expiry, voids and account or security emails cannot be turned off. | Should |
| FR-07-053 | Turning an email off keeps the in-app notification. | Should |

## Business rules

| ID | Rule |
| --- | --- |
| BR-07-01 | A signing link and a one-time code are secrets. The outbox stores a notification's payload encrypted (AES-256-GCM, key `NOTIFICATIONS_KEY`) and wipes the payload once the provider accepts it, or it fails or is dropped; only kind, recipient, status and times remain. |
| BR-07-02 | Signers cannot opt out of emails about an envelope they were asked to sign: those are transactional. The footer still says how to report an email they didn't expect. |
| BR-07-03 | Emails go only to addresses on the envelope or to members of the organization. Nothing is sent to an address after a void or a correction removed it, except the one notice that it was removed (FR-03-053, FR-03-055). |
| BR-07-04 | A notification queued for a recipient whose link was revoked before it was sent (a correction or void in between) is dropped, not sent. |
| BR-07-05 | An address that hard-bounced or complained is not emailed again by any organization for 30 days, except one-time codes requested by the signer. A correction to a new address clears it for that envelope. |
| BR-07-06 | Brand colour and logo come from the organization as it is when the email is rendered, not when the envelope was sent. |
| BR-07-07 | SMS codes are limited to 3 per recipient per hour and 50 per organization per day, on top of the code limits in FRD-04. |
| BR-07-08 | A member never gets two emails for one event: the sender of an envelope who is also a Copia recipient gets the sender version only. |
| BR-07-09 | Times in emails are shown in America/Panama with the date written out ("15 de diciembre de 2026, 23:59"). |
| BR-07-10 | Subjects and preview text never include field values, the sender's message, or the decline or void reason; the reason is shown only in the body. |

## Email catalogue and messages

Fifteen messages cover the ten existing notification kinds, the new bounce notice, and their audiences. Signer copy uses usted, member copy uses tú (XR-01). Keys live under `email.envelope.<kind>.<audience>` in `es-PA.json`.

| Kind | To | Trigger | Subject | Button |
| --- | --- | --- | --- | --- |
| `signing_request` | Signer, Copia | FR-03-041, routing turn, correction | The envelope subject; default "Por favor firme: {título}" (FR-03-030) | Revisar y firmar (Copia: Ver documento) |
| `reminder` | Signer | FR-03-032, FR-03-052 | Recordatorio: {asunto} | Revisar y firmar |
| `verification_code` | Signer | FR-04-010 | Su código para firmar {título} | — |
| `verification_code` (SMS) | Signer | FR-04-010 with SMS | — | — |
| `recipient_signed` | Sender | `recipient.signed` | {firmante} firmó {título} | Ver sobre |
| `recipient_declined` | Sender | `recipient.declined` | {firmante} rechazó {título} | Ver sobre |
| `recipient_declined` | Other notified recipients | `recipient.declined` | Se rechazó {título} | — |
| `envelope_completed` | Sender | `envelope.sealed` | Completado: {título} | Descargar |
| `envelope_completed` | Signers, Copia | `envelope.sealed` | Completado: {título} | Descargar (PDF attached when ≤ 10 MB) |
| `expiring_soon` | Pending signers | `envelope.expiring_soon` | Vence pronto: {título} | Revisar y firmar |
| `expiring_soon` | Sender | `envelope.expiring_soon` | Tu sobre {título} vence el {fecha} | Ver sobre |
| `expired` | Sender, pending signers | `envelope.expired` | Venció: {título} | Sender: Ver sobre |
| `voided` | Notified recipients | FR-03-055 | Anulado: {título} | — |
| `recipient_corrected_old_address` | Old address | FR-03-053 | Ya no necesita firmar {título} | — |
| `delivery_bounced` (new) | Sender | FR-07-021 | No pudimos entregar {título} a {correo} | Corregir correo |

### Sample copy

| Key | Text |
| --- | --- |
| `email.envelope.signingRequest.lead` | {remitente}, de {organización}, le envió "{título}" para firmar. |
| `email.envelope.signingRequest.expiry` | Puede firmar hasta el {fecha}. |
| `email.envelope.signingRequest.messageLabel` | Mensaje de {remitente}: |
| `email.envelope.reminder.lead` | Le recordamos que "{título}" de {organización} espera su firma. |
| `email.envelope.code.lead` | Su código de verificación es {código}. Vence en {minutos} minutos. No lo comparta con nadie. |
| `sms.envelope.code` | SignaTrak: su código es {código}. No lo comparta. |
| `email.envelope.signed.sender` | {firmante} firmó "{título}". Faltan {pendientes} firmas. |
| `email.envelope.declined.sender` | {firmante} rechazó "{título}". Motivo: {motivo} |
| `email.envelope.completed.recipient` | "{título}" está completo. Adjuntamos el documento firmado con su certificado. |
| `email.envelope.voided.recipient` | {organización} anuló "{título}". Ya no necesita firmarlo. Motivo: {motivo} |
| `email.envelope.bounced.sender` | No pudimos entregar "{título}" a {correo}. Revisa la dirección y corrígela para reenviar. |
| `email.footer.signer` | Enviado por {remitente} ({organización}) a través de SignaTrak. Si no esperaba este correo, no abra el enlace y responda a este mensaje. |
| `notifications.bell.empty` | No tienes notificaciones nuevas. |
| `notifications.markAllRead` | Marcar todo como leído |
| `profile.notifications.title` | Notificaciones |

## Data model

Three new tables and one new column. Notification code moves to a new util lib, `libs/server/notifications`, which both `server-auth` (account emails) and the envelope libs use; the `Notifier` port in `server-core` stays as the interface the envelope services call.

| Entity | Table | Fields | Notes |
| --- | --- | --- | --- |
| Notification | `notifications` (new) | id, organizationId, envelopeId?, recipientId?, userId?, kind, audience, channel (email, sms), toAddress, payloadEncrypted?, status (queued, sending, sent, delivered, delayed, bounced, complained, failed, dropped), attempts, providerMessageId, lastError, createdAt, sentAt, deliveredAt | The outbox (FR-07-001). The delivery record; the queue itself lives in pg-boss's own pgboss schema; unique on providerMessageId. Payload wiped at a final status (BR-07-01). Rows kept 1 year. |
| Suppression | `email_suppressions` (new) | email, reason (bounced, complained), createdAt, expiresAt | BR-07-05. Lower-case email as key. |
| InAppNotification | `in_app_notifications` (new) | id, userId, organizationId, envelopeId, kind, params (jsonb), readAt, createdAt | FR-07-050. Scoped by organization (XR-03); deleted after 90 days. |
| User | `users` | + `notificationPreferences` jsonb `{ recipientSigned, envelopeCompleted, expiringSoon }`, all true by default | FR-07-052. Validated in `libs/shared/domain`. |

### Configuration

| Variable | Needed | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | Production (exists) | Sending |
| `RESEND_WEBHOOK_SECRET` | Production | Verifying delivery webhooks (FR-07-020) |
| `EMAIL_FROM_NOTIFICATIONS` | Production | `notificaciones@` address for envelope emails (FR-07-017) |
| `NOTIFICATIONS_KEY` | Production | 32-byte key for payload encryption (BR-07-01); generated outside production |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | Optional | SMS codes; SMS is hidden without them (FR-07-041) |

## Events and audit

Delivery results for signers go on the envelope's audit trail, because a delivered or bounced signing request is evidence of when the signer was asked (FRD-06). Results for member emails stay in the outbox only.

| Event | Trigger | Audit trail | Notification | Webhook (FRD-08) |
| --- | --- | --- | --- | --- |
| `recipient.email_delivered` | Resend `email.delivered` for a signing request, reminder or completed copy | Yes (kind, masked address) | — | — |
| `recipient.email_bounced` | Resend `email.bounced` or `email.complained`, or a permanent refusal (FR-07-004) | Yes (kind, masked address, bounce type) | `delivery_bounced` to sender, in-app | `recipient.email_bounced` |
| `recipient.sms_sent` | Twilio accepted an SMS code | Yes (masked phone) | — | — |
| `notification.failed` | Last retry failed (FR-07-003) | No | Operations alert in logs | — |

`recipient.code_sent` (FRD-04) is still written when the code is queued; `recipient.sms_sent` adds the provider's acceptance. Masking follows FRD-04 (`j***@correo.com`, `+507 ****-1234`).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-07-01 | A draft with signers A and B, routing off | the member sends it | one `signing_request` row per signer is in the outbox in the same transaction as `envelope.sent`, and each signer receives one email within 30 seconds |
| AC-07-02 | Sending fails because the transaction rolls back | — | the outbox holds no rows for that envelope and no email is sent |
| AC-07-03 | Resend returns a 500 on the first try | the dispatcher retries | the email is sent once, with the same idempotency key, and the row is `sent` with attempts 2 |
| AC-07-04 | "Notaría Central" has a logo and colour #1F4E79 | signer A gets the request | the HTML shows the logo and a #1F4E79 header bar; the text part has the same words and the link |
| AC-07-05 | The sender's message contains `<a href="x">clic</a>` | the request is rendered | the signer sees the characters as typed, not a link |
| AC-07-06 | A request to b@noexiste.pa bounces | Resend posts `email.bounced` | B shows "Correo rebotado", the sender gets `delivery_bounced` and a bell item, and the trail has `recipient.email_bounced` with `b***@noexiste.pa` |
| AC-07-07 | The same webhook event arrives twice | — | the status and the trail change once |
| AC-07-08 | A webhook with a wrong signature | it reaches the endpoint | it gets 401 and nothing changes |
| AC-07-09 | A request is queued and the sender corrects B's email before it goes out | the dispatcher runs | the old request is `dropped` and only the new address gets an email (BR-07-04) |
| AC-07-10 | A 3 MB envelope is sealed | the completed copy goes out | every recipient's email has the sealed PDF attached |
| AC-07-11 | A 14 MB envelope is sealed | the completed copy goes out | the email has a download link valid 30 days and no attachment |
| AC-07-12 | Signer C chose SMS and Twilio is configured | C asks for a code | C gets one SMS with the code and no link; the trail has `recipient.sms_sent` |
| AC-07-13 | Twilio is not configured | a member edits a signer | the SMS verification option is not shown |
| AC-07-14 | A member turned off "recipient signed" emails | a signer signs | no email goes to the member and a bell item appears |
| AC-07-15 | A signing request was delivered | the payload is checked | the stored payload is empty and no row holds the signing link |
| AC-07-16 | The sender is also a Copia recipient | the envelope completes | they receive exactly one completed email |

## Decisions

Ten proposed decisions, each with the main alternative. The build follows in three stacked PRs: (1) outbox, renderer, delivery, the catalogue with branding and the completed copy; (2) Resend webhooks, bounces, suppressions and the audit events; (3) SMS codes, the bell and preferences.

- [x] **Durable queue with pg-boss:** each notification gets a row in `notifications` (its delivery record) and a [pg-boss](https://pgboss.io/api/jobs) job, both written in the same Drizzle transaction through pg-boss's `fromDrizzle` adapter, so a rollback drops both. pg-boss runs in its own `pgboss` schema in the existing Postgres and gives retries with backoff, a dead-letter queue and safe multi-instance workers. Today notifications are held in memory and sent after commit, so a crash or a Resend outage loses them. Alternatives: Graphile Worker (also Postgres, close second); BullMQ, which needs Redis and still an outbox, since Redis can't join the database transaction.
- [x] **Templates in code:** emails are TypeScript functions that build table-based HTML with inline styles plus a text part, from `es-PA.json` keys. No new dependency. Alternative: React Email or MJML, which give nicer tooling but add a build step and a React dependency to the server.
- [x] **Sender identity:** envelope emails come from "{Remitente} vía SignaTrak" at a `notificaciones@` address with Reply-To set to the sender. Alternative: the organization's name as display name, with no Reply-To.
- [x] **Completed copy:** attach the sealed PDF when it is 10 MB or smaller; otherwise send a 30-day download link. Alternative: always a link, never an attachment.
- [x] **Delivery tracking:** use Resend webhooks for delivered, delayed, bounced, complained and failed; show bounces to the sender and record signer delivery on the audit trail. Opens and clicks are not tracked. Alternative: also track opens, which needs a tracking pixel.
- [x] **SMS codes:** send one-time codes by SMS through Twilio when it is configured, and hide the SMS option otherwise. Twilio lists US$0.1836 per message to Panama ([Twilio pricing](https://www.twilio.com/en-us/sms/pricing/pa)). Alternative: drop SMS from the pilot entirely.
- [x] **In-app bell:** members get a notification bell for signed, declined, completed, bounced, expiring and expired, in this FRD. Alternative: email only for the MVP; the bell later.
- [x] **Member preferences:** members can turn off emails for recipient signed, envelope completed and expiring soon; everything else always goes out. Signers cannot opt out of transactional email. Alternative: no preferences in the MVP.
- [x] **Secrets in the outbox:** payloads with signing links or codes are encrypted with `NOTIFICATIONS_KEY` and wiped once the email reaches a final status. Alternative: store only ids and rebuild the link at send time, which means issuing a new access token per send.
- [x] **Bounce suppression:** an address that hard-bounces or complains is not emailed for 30 days across all organizations, except codes the signer asks for. Alternative: rely on Resend's own suppression list and show it only.

## Open questions

- [ ] **Sending domain:** which domain sends the emails, and who sets its SPF, DKIM and DMARC records in DNS for Resend? Without them, signing requests are likely to land in spam.
- [ ] **Signer footer text:** the footer and the completed-copy wording need Panamanian counsel review, alongside the consent text (Ley 51 de 2008, Ley 81 de 2019).
- [ ] **SMS sender in Panama:** whether Twilio can send from an alphanumeric "SignaTrak" sender in Panama or needs a long number; to confirm when the Twilio account is set up.
- [ ] **Outbox retention:** delivery rows are kept 1 year (without payloads). Confirm against the data retention policy still to be agreed with counsel.

## Sources

- [Resend webhook event types](https://resend.com/docs/webhooks/event-types)
- [Twilio SMS pricing for Panama](https://www.twilio.com/en-us/sms/pricing/pa)
