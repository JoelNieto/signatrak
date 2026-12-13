# SignaTrak MVP — FRD-00 Overview

Dec 12, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-13 (doc revision 13). The doc on claude.ai (https://claude.ai/artifact/KVmFc1CmQV962TbhM1mxcw) is where it is edited; re-export here when it changes.

## Purpose

The SignaTrak MVP is specified as nine FRDs: this overview (FRD-00) plus one document per module (FRD-01 to FRD-08). This overview holds what every module shares: scope, legal basis, roles, the domain model, cross-cutting requirements and conventions. Module FRDs reference it instead of repeating it.

- Requirements are written in English. All user-facing copy (screens, emails, errors, PDFs) is specified in Spanish (Panamá), following the voice rules in the brand decisions.
- Technical choices live in the project's `tech-stack.md`. FRDs describe behaviour, not implementation, except where a constraint is functional (for example, the PDF seal format).

## Product summary and MVP goals

SignaTrak lets a Panamanian business upload a PDF, place signature fields, send it to one or more signers, and receive a sealed PDF with a certificate of completion that proves who signed, when and how. The MVP targets small and mid-size organizations that today print, sign and scan, or pay for a foreign e-sign tool priced in USD per seat.

The MVP is done when:

1. A sender can go from uploading a PDF to sending it for signature in under 5 minutes, without training.
2. A signer can sign on a phone, with no account, in under 2 minutes.
3. Every completed envelope produces a tamper-evident PDF and a certificate that a third party can verify on a public page.
4. An organization can invite teammates, share templates and see all envelopes sent by its members.
5. A developer can create and send an envelope from a template through the REST API and receive status by webhook.

PDF handling (rendering, field flattening, sealing) is built in-house; no PDFTron/Apryse dependency.

## Legal basis

The MVP offers simple electronic signature (*firma electrónica*) only. Qualified electronic signature (*firma electrónica calificada*) is deferred to a later release. This section is a product framing, not legal advice; it must be reviewed by Panamanian counsel before launch.

- **Framework:** [Ley 51 de 22 de julio de 2008](https://www.organojudicial.gob.pa/uploads/blogs.dir/28/2026/07/465/ley-51-de-22-de-julio-de-2008-que-define-y-regula-los-documentos-electronicos-y-las-firmas-electronicas-y-la-prestacion-de-servicios-de-almacenamiento-tecnologico.pdf), amended by [Ley 82 de 9 de noviembre de 2012](https://registro-publico.gob.pa/images/stories/Ley82de2012atribucionesalRPPparaserAutoridadRegistradoraycertificadoraraiz.pdf) and regulated by Decreto Ejecutivo 684 de 18 de octubre de 2013.
- **Simple e-signature:** data linked to an electronic document that a person uses to identify themselves and accept its content. Its evidentiary weight rests on what the platform can prove: identity signals, intent, consent and document integrity.
- **Qualified e-signature:** backed by a qualified certificate from a certification provider registered with the Dirección Nacional de Firma Electrónica (Registro Público). Out of MVP scope.

What the product must therefore guarantee for every signature:

| Element | How the MVP provides it | Specified in |
| --- | --- | --- |
| Identity | Unique link to the signer's email + one-time code (email by default, SMS optional) | FRD-04 |
| Intent | Explicit "Firmar" action on each required field, separate from viewing | FRD-04 |
| Consent to sign electronically | Unchecked consent checkbox before the first signature | FRD-04 |
| Integrity | Document hash at send and at completion; PDF sealed by the platform certificate (PAdES) | FRD-06 |
| Evidence | Immutable audit trail with timestamps, IP and user agent; certificate of completion | FRD-06 |

## Users and roles

There are two kinds of people: members, who have an account inside an organization, and signers, who act through a link and never need an account. A member can also be a signer.

| Role | Account | Can do | Addressed as |
| --- | --- | --- | --- |
| Owner | Yes | Everything an Admin can, plus delete the organization and transfer ownership. One per organization. | *tú* |
| Admin | Yes | Manage members, roles, org settings, API keys and webhooks; see all envelopes in the organization. | *tú* |
| Member (sender) | Yes | Create, send and manage own envelopes; use and create shared templates; see envelopes shared with them. | *tú* |
| Signer | No | Open the envelope link, verify identity, review, sign or decline; download the completed PDF. | *usted* |
| CC recipient | No | Receive a copy of the completed envelope; no action required. | *usted* |
| API client | API key | Act on behalf of the organization through the public API, scoped by key permissions. | n/a |

Primary personas for the MVP:

- **Office administrator at an SME** (law firm, real estate agency, clinic). Sends the same kinds of documents every week; values speed and templates.
- **Signer on a phone.** Receives a link by email or WhatsApp-forwarded email; has never used SignaTrak.
- **Developer at a software company.** Embeds signing into their own system (for example, Skooltrak or Custodia) through the API.

## MVP scope: FRD index

The MVP is the core send-and-sign flow plus templates, teams and the public API. Each row is one FRD; the order is the suggested writing and build order.

| FRD | Module | Covers |
| --- | --- | --- |
| FRD-01 | Accounts and authentication | Sign-up, email verification, login, password reset, MFA (TOTP), sessions, profile and saved signature |
| FRD-02 | Organizations and teams | Create organization, invite members, roles, member management, org settings and branding (logo, colour) |
| FRD-03 | Documents and envelopes | Upload PDF, prepare (place fields), recipients and routing order, send, reminders, expiration, void, correct, dashboard and search |
| FRD-04 | Signing ceremony | Signer link, identity check (OTP), consent, review, adopt signature, fill fields, sign, decline, completion screen, mobile-first UX |
| FRD-05 | Templates | Create from PDF, roles instead of people, default fields and messages, share within organization, send from template |
| FRD-06 | Audit trail, sealing and certificate | Event log, document hashing, PAdES seal, certificate of completion, public verification page, retention and download |
| FRD-07 | Notifications | Transactional emails (request, reminder, completed, declined, voided, expiring), Spanish templates, delivery tracking, in-app notifications |
| FRD-08 | Public API and webhooks | API keys and scopes, REST endpoints for envelopes and templates, OpenAPI docs, idempotency, rate limits, webhook subscriptions and signing |

## Out of scope for MVP

These are deliberately excluded. Designs and the data model should not block them, but no FRD specifies them yet.

- Qualified electronic signature and certificate-based signing by the signer
- Billing, plans, payments and usage limits (the MVP runs on manual onboarding)
- AI features and the MCP server
- Bulk send (one template to many recipients)
- In-person signing on the sender's device
- Identity verification beyond OTP (ID document scan, selfie, government ID lookup)
- Non-PDF uploads (Word, images); senders convert to PDF first
- SSO (SAML/OIDC) and SCIM provisioning
- Embedded signing inside third-party apps (iframe/SDK)
- Native mobile apps; the web app is responsive instead
- English UI; the MVP ships in Spanish only, with copy kept in translation files

## Cross-cutting requirements

These apply to every module. Module FRDs cite them by ID instead of restating them. Numeric targets are proposed and open to revision.

| ID | Area | Requirement | Priority |
| --- | --- | --- | --- |
| XR-01 | Language | All UI, emails and generated PDFs are in Spanish (Panamá). Senders are addressed as *tú*, signers as *usted*. All strings live in translation files. | Must |
| XR-02 | Dates and time | Times are stored in UTC and shown in America/Panama (UTC-05:00), format dd/mm/aaaa HH:mm. The audit trail and certificate also show UTC. | Must |
| XR-03 | Multi-tenancy | Every record belongs to one organization. No query, API call or file URL can return another organization's data. | Must |
| XR-04 | Authorization | Every action is checked against role (FRD-02) and ownership. Signers are limited to their own envelope and recipient record by a scoped token. | Must |
| XR-05 | Audit | Every state change on an envelope, document, recipient or template writes an append-only audit event (FRD-06). | Must |
| XR-06 | Data protection | Documents are encrypted at rest and served only through short-lived signed URLs. Personal data handling follows Panama's Ley 81 de 2019 on personal data protection (to confirm with counsel). | Must |
| XR-07 | Transport | HTTPS only, HSTS enabled, TLS 1.2 or higher. | Must |
| XR-08 | Mobile | The signing ceremony works on a 360 px wide screen with touch. The sender app is usable on tablet and desktop; phone support for senders is view-only. | Must |
| XR-09 | Accessibility | Signing ceremony meets WCAG 2.2 AA: keyboard navigation, labels, contrast, focus order. | Should |
| XR-10 | Performance | A 20-page PDF up to 10 MB is ready to prepare within 10 s of upload. Signer pages load in under 3 s on a 4G connection. | Should |
| XR-11 | Availability | 99.5% monthly uptime for signing and verification pages. | Should |
| XR-12 | Limits | Max 25 MB and 200 pages per PDF, 10 documents and 20 recipients per envelope. | Must |
| XR-13 | Brand | UI follows the SignaTrak design system (tokens, components, status colours). Seal Gold is used only for proof and certification. | Must |
| XR-14 | Retention | Completed envelopes and their audit trail are retained for at least the period counsel defines; deletion never removes the audit record of a completed envelope. | Must |

## Core domain model and envelope lifecycle

The envelope is the centre of the model: everything a sender does, a signer sees or the audit trail records hangs off one envelope. Module FRDs extend these entities but do not rename them.

| Entity | Belongs to | Key fields | Owning FRD |
| --- | --- | --- | --- |
| User | — | email, name, password hash, MFA, saved signature | FRD-01 |
| Organization | — | name, logo, brand colour, settings | FRD-02 |
| Membership | Organization + User | role (Owner, Admin, Member) | FRD-02 |
| Envelope | Organization | title, message, sender, status, expires at, reminder policy | FRD-03 |
| Document | Envelope | original file, page count, hash at send, order | FRD-03 |
| Recipient | Envelope | name, email, phone, type (Signer, CC), routing order, status, access token | FRD-03 |
| Field | Document + Recipient | type, page, x, y, width, height, required, value | FRD-03 |
| Template | Organization | name, documents, roles, fields, default message, shared flag | FRD-05 |
| Audit event | Envelope | type, actor, timestamp, IP, user agent, payload, previous-event hash | FRD-06 |
| Completed artifact | Envelope | sealed PDF, certificate PDF, final hash, verification code | FRD-06 |
| API key | Organization | name, prefix, hashed secret, scopes, last used | FRD-08 |
| Webhook subscription | Organization | URL, events, signing secret, status | FRD-08 |

Recipients have their own status (Pendiente, Enviado, Visto, Firmado, Rechazado). The envelope status below is derived from them, except Anulado, which only the sender sets.

```mermaid
---
title: An envelope ends signed, declined, expired or voided
---
stateDiagram-v2
    direction LR
    Borrador: Borrador (Draft)
    Enviado: Enviado (Sent)
    Visto: Visto (Viewed)
    Firmado: Firmado (Completed)
    Rechazado: Rechazado (Declined)
    Vencido: Vencido (Expired)
    Anulado: Anulado (Voided)
    [*] --> Borrador
    Borrador --> Enviado: enviar
    state "En curso · in progress" as EnCurso {
        Enviado --> Visto: abre
    }
    Visto --> Firmado: todos firman
    EnCurso --> Rechazado: any signer declines
    EnCurso --> Vencido: expiry date passes unsigned
    EnCurso --> Anulado: sender voids it
    Firmado --> [*]
    Rechazado --> [*]
    Vencido --> [*]
    Anulado --> [*]
```

While an envelope is Enviado or Visto, any decline, the expiry date or a void ends it; only when every signer has signed does it become Firmado and get sealed (FRD-06). Anulado has no colour in the brand status palette yet; it uses the neutral badge until one is chosen.

## Conventions

Every module FRD uses the same structure and ID scheme, so requirements can be traced to tickets and tests.

**Requirement IDs:** `FR-<module>-<nnn>`, for example `FR-03-012`. IDs are never reused; a dropped requirement is marked Removed. Cross-cutting requirements use `XR-nn`; business rules use `BR-<module>-<nn>`.

**Priority (MoSCoW):** Must = MVP blocker; Should = in MVP unless it threatens the date; Could = only if time allows; Won't = explicitly deferred.

**Acceptance criteria:** Given / When / Then, one scenario per behaviour, in English, with Spanish UI strings quoted exactly.

**Structure of each module FRD:**

1. Summary and scope
2. User stories
3. Functional requirements (ID, description, priority)
4. Business rules and validations
5. Screens and UI copy (Spanish)
6. States and transitions
7. Data touched (entities and key fields)
8. Audit events emitted
9. Notifications triggered
10. API surface (GraphQL for the app, REST where public)
11. Acceptance criteria
12. Open questions

## Glossary

English terms are used in code and FRDs; the Spanish term is what users see.

| Term | UI (es-PA) | Meaning |
| --- | --- | --- |
| Organization | Organización | The tenant: a company or firm with members, templates and envelopes |
| Member | Miembro | A person with an account in an organization |
| Envelope | Sobre | One signing transaction: documents, recipients, fields, messages and status |
| Document | Documento | A PDF inside an envelope |
| Recipient | Destinatario | A person on an envelope; type Signer or CC |
| Signer | Firmante | A recipient who must sign |
| Field | Campo | A placed element on a page: signature, initials, name, date signed, text, checkbox |
| Routing order | Orden de firma | Sequence in which recipients act; equal numbers act in parallel |
| Template | Plantilla | A reusable envelope with roles instead of named recipients |
| Role | Rol | A placeholder recipient in a template, for example "Cliente" |
| Signing ceremony | Proceso de firma | The signer's flow from opening the link to completion |
| Audit trail | Registro de auditoría | Append-only list of events for an envelope |
| Certificate of completion | Certificado de finalización | PDF page(s) summarizing signers, evidence and hashes |
| Seal | Sello | The platform's PAdES digital signature applied to the completed PDF |
| OTP | Código de verificación | One-time code sent to the signer to confirm identity |

## Open questions

- [ ] Counsel review: does simple e-signature with OTP + audit trail cover the target customers' main documents, and which acts are excluded or require qualified signature?
- [ ] Retention period for completed envelopes and audit data (XR-14).
- [ ] Confirm personal data obligations under Ley 81 de 2019, including cross-border hosting of documents.
- [ ] Platform seal certificate: self-issued, a commercial CA (AATL-listed so Adobe shows it as trusted), or Registro Público?
- [ ] SMS OTP provider and cost per message in Panama; is SMS a Must or a Should?
- [ ] Can a sender's organization be on a free pilot with no billing, and for how long?
- [ ] Final product name pending domain and DIGERPI trademark checks (SignaTrak is the working name).

## Sources

- [Ley 51 de 2008 (Órgano Judicial)](https://www.organojudicial.gob.pa/uploads/blogs.dir/28/2026/07/465/ley-51-de-22-de-julio-de-2008-que-define-y-regula-los-documentos-electronicos-y-las-firmas-electronicas-y-la-prestacion-de-servicios-de-almacenamiento-tecnologico.pdf)
- [Ley 82 de 2012 (Registro Público)](https://registro-publico.gob.pa/images/stories/Ley82de2012atribucionesalRPPparaserAutoridadRegistradoraycertificadoraraiz.pdf)
- [Legal feasibility of electronic signatures in Panama (Chambers)](https://chambers.com/articles/legal-feasibility-of-electronic-signatures-in-the-republic-of-panama)
