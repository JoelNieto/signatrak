# SignaTrak MVP — FRD-05 Templates

Dec 14, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-14 (doc revision 16). The doc on claude.ai (https://claude.ai/artifact/Th9Y2cSWon3zUasAM7HviQ) is where it is edited; re-export here when it changes. Approved 2026-12-14.

## Purpose and scope

A template (plantilla) is a reusable envelope: documents, fields, subject, message and settings are prepared once, with roles such as "Cliente" in place of real people. Sending from a template turns it into a normal draft envelope (FRD-03) in a few seconds: the sender only names who plays each role.

Templates serve the office administrator who sends the same lease, consent form or service agreement every week (FRD-00 personas). They are also how the public API creates envelopes: FRD-08 lets API clients create envelopes only from a template (the code already refuses `createDraft` for API actors with `apiCreatesFromTemplate`).

**In scope:** creating a template from uploaded PDFs or from an existing envelope; roles with type, routing order, verification method and an optional fixed person; fields assigned to roles; default subject, message, expiry, reminders and routing; private or shared within the organization; using a template to start a draft; editing, duplicating and deleting templates; the template list and its screens; template events.

**Out of scope:** bulk send (one template to many recipients, FRD-00 non-goal); fields pre-filled by the sender at send time; template versions; sharing across organizations; template REST endpoints (FRD-08 builds them on this FRD's services); converting PDF form fields into fields (FR-03-005).

**Today:** a `templates` table exists with JSON placeholders (`documents`, `roles`, `fields`) and envelopes have `sourceTemplateId`. No service, API or screen uses them.

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-05-01 | Member | build a template from my usual PDF with fields for "Cliente" and "Arrendador" | I never place the same fields twice |
| US-05-02 | Member | send a template by typing only each role's name and email | a routine envelope takes under a minute |
| US-05-03 | Member | save an envelope I already prepared as a template | I don't rebuild it from scratch |
| US-05-04 | Member | share a template with my whole organization | colleagues send the same approved version |
| US-05-05 | Admin | control the shared templates | nobody changes the approved contract by mistake |
| US-05-06 | Member | keep a role always filled by the same person (the manager who countersigns) | I don't type them every time |
| US-05-07 | Developer (FRD-08) | create an envelope from a template, naming people by role key | my system can send without the editor |

## Functional requirements

### Creating a template

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-05-001 | A member creates a template from "Plantillas > Nueva plantilla" by uploading one or more PDFs, with the same upload checks as envelopes (FR-03-002 to FR-03-005). | Must |
| FR-05-002 | "Guardar como plantilla" on any envelope the member can manage copies its documents, fields, subject, message and settings into a new template. Each recipient becomes a role named after the recipient's type and position ("Firmante 1", "Copia 1"), with no person attached. | Should |
| FR-05-003 | A template has a name (required, up to 120 characters) and an optional description (up to 500). The name is unique among the templates the member can see. | Must |
| FR-05-004 | A template can be saved incomplete (no roles or no fields). It is marked "Incompleta" and cannot be used until it has at least one document and one signer role. | Must |

### Roles

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-05-010 | A role has a name ("Cliente"), a type (Firmante or Copia), a routing order when routing is on, and a verification method (email or SMS when available, FR-07-041). Names are unique within the template. | Must |
| FR-05-011 | A role may name a fixed person (name and email, optional phone). When the template is used, that role is filled in already and the sender can still change it. | Should |
| FR-05-012 | Each role has a stable key (a slug of its first name, "cliente") that does not change when the role is renamed. FRD-08 uses it to fill roles by API. | Must |
| FR-05-013 | Up to 20 roles per template, the same limit as recipients on an envelope. | Must |

### Fields, message and settings

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-05-020 | The template editor is the envelope editor (FR-03-020 to FR-03-027) with roles in place of recipients: fields are assigned to a role and take that role's colour. | Must |
| FR-05-021 | The template stores a default subject (up to 200 characters) and message (up to 1,000). The subject may use {título} for the envelope title. | Must |
| FR-05-022 | The template stores expiry days, reminder on/off and interval, and routing on/off, within the organization's limits (FRD-02). Empty means "use the organization default". | Must |

### Using a template

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-05-030 | "Usar plantilla" asks for the name and email (and phone, for SMS roles) of each role, with the same autocomplete as recipients (FR-03-012). Fixed roles arrive filled in. | Must |
| FR-05-031 | Confirming creates a draft envelope with a copy of the documents, the fields assigned to the new recipients, the subject, message and settings, and `sourceTemplateId` set. The sender lands on "Revisar y enviar" (FR-03-033). | Must |
| FR-05-032 | The draft is an ordinary envelope: everything stays editable before sending, and later changes to the template never reach it. | Must |
| FR-05-033 | A role may be left empty in the dialog; its fields are then removed from the draft and the sender sees which ones were dropped. At least one signer is required. | Should |
| FR-05-034 | "Nuevo sobre" offers "Desde plantilla", which opens the template list in picking mode. | Must |

### Managing templates

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-05-040 | "Plantillas" lists the templates the member can see, with tabs "Mis plantillas" and "Compartidas", search by name, and for each: name, documents, roles, owner, last change and times used. | Must |
| FR-05-041 | The owner can share a template with the whole organization or make it private again. | Must |
| FR-05-042 | "Duplicar" makes a private copy owned by the member, for any template they can see. | Must |
| FR-05-043 | Deleting a template removes it and its document copies. Envelopes already created from it keep their own copies and show the template's name as plain text. | Must |
| FR-05-044 | When a member leaves the organization (FR-02-012), their private templates move to the member who receives their drafts; shared ones keep working. | Must |

## Business rules

| ID | Rule |
| --- | --- |
| BR-05-01 | A private template is visible only to its owner. A shared template is visible to every member of its organization and to API clients of that organization (FRD-08). Cross-tenant access looks like not found (XR-03). |
| BR-05-02 | Only the owner and Admins or the Owner of the organization can edit, share, unshare or delete a shared template. Other members can use and duplicate it. |
| BR-05-03 | Using a template copies everything into the envelope at that moment. An envelope never reads its template again, so edits and deletion never change a draft or sent envelope. |
| BR-05-04 | Document copies are made in object storage, not by reference, so deleting a template frees only its own files. |
| BR-05-05 | Each document keeps its SHA-256 from upload. The envelope's copy carries the same hash, which the sealing certificate lists (FR-06). |
| BR-05-06 | Template settings follow the envelope ranges (expiry 1 to 120 days, reminders every 1 to 30 days). A setting left empty takes the organization's default (FR-02-021) when the template is used, not when it was saved. |
| BR-05-07 | An organization can hold up to 500 templates; each template follows the envelope limits for documents (10), roles (20) and fields (2,000). |
| BR-05-08 | Role keys are unique within a template, lower case, letters, digits and hyphens. Renaming a role keeps its key; deleting it frees the key. |

## Screens and messages

Member copy uses tú (XR-01). Keys go under `templates.*` in `es-PA.json`.

| Screen | Route | What it shows |
| --- | --- | --- |
| Plantillas | /plantillas | Tabs Mis plantillas / Compartidas, search, "Nueva plantilla"; per row: name, "Compartida" badge, "Incompleta" badge, roles, owner, last change, times used; actions Usar, Editar, Duplicar, Compartir, Eliminar |
| Template editor | /plantillas/{id}/editar | The envelope editor's steps (Documentos, Roles, Campos, Mensaje y ajustes) with "Guardar" in place of "Enviar" |
| Usar plantilla | dialog over the list | One row per role: role name, name, email, phone for SMS roles; "Crear borrador" |
| Nuevo sobre | /sobres | A menu: "Subir documentos" or "Desde plantilla" |
| Envelope detail | /sobres/{id} | "Creado desde la plantilla {nombre}" (plain text once the template is deleted) and "Guardar como plantilla" |

| Key | Text |
| --- | --- |
| `templates.title` | Plantillas |
| `templates.new` | Nueva plantilla |
| `templates.empty` | Aún no tienes plantillas. Crea una para enviar en segundos los documentos que usas seguido. |
| `templates.incomplete` | Incompleta: agrega un documento y al menos un rol firmante para usarla. |
| `templates.use.title` | Usar "{nombre}" |
| `templates.use.submit` | Crear borrador |
| `templates.use.dropped` | Quitamos {n} campos del rol {rol} porque lo dejaste vacío. |
| `templates.share.confirm` | Todos en {organización} podrán usar esta plantilla. Solo tú y los administradores podrán cambiarla. |
| `templates.delete.confirm` | Se eliminará "{nombre}". Los sobres creados con ella no cambian. |
| `templates.saveFromEnvelope` | Guardar como plantilla |
| `templates.settings.orgDefault` | Usar el valor de tu organización ({valor}) |

## Data model, API and events

The JSON placeholder columns on `templates` give way to three child tables that mirror the envelope ones, so the editor and the copy-on-use code work on the same shapes.

| Entity | Table | Fields | Notes |
| --- | --- | --- | --- |
| Template | `templates` (changed) | id, organizationId, ownerId, name, description, shared, defaultSubject, defaultMessage, expiryDays, reminderEnabled, reminderIntervalDays, routingEnabled, timesUsed, createdAt, updatedAt | Drops `documents`, `roles`, `fields` JSON. Unique (organizationId, lower(name)) per visibility (FR-05-003). |
| TemplateDocument | `template_documents` (new) | id, templateId, organizationId, name, position, storageKey, pageCount, pageSizes, sha256 | Same processing as `documents` (FR-03-003). |
| TemplateRole | `template_roles` (new) | id, templateId, organizationId, key, name, type, routingOrder, verificationMethod, fixedName, fixedEmail, fixedPhone, colour | FR-05-010 to FR-05-012. |
| TemplateField | `template_fields` (new) | id, templateId, organizationId, documentId, roleId, type, page, x, y, width, height, required, label, placeholder, maxLength | Same geometry as `fields` (FR-03-025). |
| TemplateEvent | `template_events` (new) | id, organizationId, templateId, type, actor, occurredAt, payload | Append-only (XR-05). Not hash-chained: the envelope trail stays per envelope. |
| Envelope | `envelopes` | `sourceTemplateId` becomes a foreign key with ON DELETE SET NULL; + `sourceTemplateName` | FR-05-043. |

**GraphQL** (web app): `templates(filter)`, `template(id)`; mutations `createTemplate`, `createTemplateFromEnvelope`, `updateTemplate`, role and field mutations shaped like the envelope editor's, `shareTemplate`, `unshareTemplate`, `duplicateTemplate`, `deleteTemplate`, and `createEnvelopeFromTemplate(templateId, roles: [{key, name, email, phone}])` returning the draft.

**REST** (file transfer only here): template document upload and page images reuse the envelope upload routes under `/v1/templates/{id}/documents`. The public template endpoints come with FRD-08.

| Event | When | Payload |
| --- | --- | --- |
| `template.created` | Created, from PDFs or an envelope | source (upload, envelope id) |
| `template.updated` | Saved after changes | what changed: documents, roles, fields, message, settings |
| `template.shared` / `template.unshared` | FR-05-041 | — |
| `template.duplicated` | FR-05-042 | new template id |
| `template.deleted` | FR-05-043 | name |
| `template.used` | FR-05-031 | envelope id |

The envelope's own `envelope.created` event (written at send, FRD-06) gains `sourceTemplateId` and the template name, so the certificate can show where the envelope came from.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-05-01 | A template "Contrato de arriendo" with 1 PDF, roles Arrendatario and Arrendador, 6 fields | Ana uses it with two people | a draft opens on "Revisar y enviar" with both recipients, 6 fields on the right people, the template's subject and message |
| AC-05-02 | Ana edits the template's message after AC-05-01 | she opens the draft | the draft keeps the old message |
| AC-05-03 | The template is deleted | Ana opens the envelope from AC-05-01 | its documents still open and it reads "Creado desde la plantilla Contrato de arriendo" without a link |
| AC-05-04 | A private template of Ana | Beto, in the same organization, opens /plantillas/{id}/editar | he gets not found |
| AC-05-05 | Ana shares the template | Beto opens Plantillas | he sees it under Compartidas and can use and duplicate it, not edit or delete it |
| AC-05-06 | A shared template | an Admin edits it | the change is saved and `template.updated` names the Admin |
| AC-05-07 | Role Arrendador fixed to gerente@inmobiliaria.pa | Ana uses the template | that row arrives filled in, and she can change it |
| AC-05-08 | Ana leaves Copia empty when using a template | she confirms | the draft has no Copia recipient and nothing else is dropped |
| AC-05-09 | A template with expiry left empty, and the organization default changed from 30 to 45 days after it was saved | Ana uses it | the draft's expiry is 45 days |
| AC-05-10 | An envelope with 2 signers and 1 Copia | Ana picks "Guardar como plantilla" | a private template exists with roles Firmante 1, Firmante 2, Copia 1 and the same fields and message |
| AC-05-11 | Ana is removed from the organization and Carla takes her work | Carla opens Plantillas | Ana's private templates are now Carla's |
| AC-05-12 | A template with no signer role | Ana tries to use it | "Usar" is disabled with the Incompleta message |

## Decisions

Nine decisions, each with the main alternative; Joel approved all nine on 2026-12-14. The build follows in three stacked PRs: (1) schema, template services, events and copy-on-use; (2) the Plantillas list, template editor and "Usar plantilla"; (3) "Guardar como plantilla", fixed roles and the hand-over on member removal.

- [x] **Storage shape:** child tables (`template_documents`, `template_roles`, `template_fields`) that mirror the envelope tables, replacing today's JSON columns. Alternative: keep JSON, which is quicker now but cannot be queried or validated like envelope fields.
- [x] **Copy on use:** using a template copies its PDFs in object storage and its fields into the envelope, so templates and envelopes never share files. Alternative: envelopes point at the template's files, which saves storage but blocks deleting a template while any envelope uses it.
- [x] **No versions:** editing a template only affects envelopes created afterwards; no version history in the MVP. Alternative: numbered versions with a "which version was used" link on each envelope.
- [x] **Sharing:** private or shared with the whole organization (no groups, matching FRD-02's decision). The owner and Admins edit shared templates; everyone else can use and duplicate them. Alternative: any member can edit any shared template.
- [x] **Fixed people on roles:** a role may carry a fixed name and email that arrive filled in and can still be changed. Alternative: every role is filled by hand each time.
- [x] **Save envelope as template:** in this FRD, from any envelope the member can manage. Alternative: templates only from uploaded PDFs.
- [x] **One editor:** the template editor reuses the envelope editor with roles in place of recipients. Alternative: a separate, simpler template editor.
- [x] **Template events:** a separate append-only `template_events` log, not part of the hash-chained envelope trail; the envelope's own trail records which template it came from. Alternative: chain template events too, which needs a per-template chain.
- [x] **Limits:** 500 templates per organization; envelope limits for documents, roles and fields. Alternative: no template limit during the pilot.

### Open questions

- [ ] Should the sender be able to type values into fields at send time (contract amount, property address) that the signer sees but cannot change? Left out of this FRD; it would need a new field kind.
- [ ] Should the public API (FRD-08) see only shared templates, or also private templates of the member who created the API key?
