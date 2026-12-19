# SignaTrak MVP — FRD-05 Templates

Dec 14, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-15 (doc revision 60). The doc on claude.ai (https://claude.ai/artifact/Th9Y2cSWon3zUasAM7HviQ) is where it is edited; re-export here when it changes. Approved 2026-12-14; sender fields amendment approved 2026-12-15.

## Purpose and scope

A template (plantilla) is a reusable envelope: documents, fields, subject, message and settings are prepared once, with roles such as "Cliente" in place of real people. Sending from a template turns it into a normal draft envelope (FRD-03) in a few seconds: the sender only names who plays each role.

Templates serve the office administrator who sends the same lease, consent form or service agreement every week (FRD-00 personas). They are also how the public API creates envelopes: FRD-08 lets API clients create envelopes only from a template (the code already refuses `createDraft` for API actors with `apiCreatesFromTemplate`).

**In scope:** creating a template from uploaded PDFs or from an existing envelope; roles with type, routing order, verification method and an optional fixed person; fields assigned to roles; default subject, message, expiry, reminders and routing; private or shared within the organization; using a template to start a draft; editing, duplicating and deleting templates; the template list and its screens; template events; sender fields, which the sender fills when creating the envelope and signers see but cannot change.

**Out of scope:** bulk send (one template to many recipients, FRD-00 non-goal); template versions; sharing across organizations; template REST endpoints (FRD-08 builds them on this FRD's services); converting PDF form fields into fields (FR-03-005).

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
| US-05-08 | Member | fill in the job title, salary and start date when I send our job contract template | the employee signs the agreed terms and cannot change them |
| US-05-09 | Developer (FRD-08) | pass those values by key when I create the envelope | contracts go out from our HR system without anyone retyping them |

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
| FR-05-030 | "Usar plantilla" asks for each role in a table like Destinatarios: one row per role with its name and type, then name, email and, for SMS roles, phone, with the same autocomplete as recipients (FR-03-012). Fixed roles arrive filled in. | Must |
| FR-05-031 | Confirming creates a draft envelope with a copy of the documents, the fields assigned to the new recipients, the subject, message and settings, and `sourceTemplateId` set. The sender lands on "Datos del sobre" when the template has sender fields (FR-05-060), else on "Revisar y enviar" (FR-03-033). | Must |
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

### Sender fields

Sender fields hold what the sender knows and the signer must not change, such as a job title, salary or start date. Fields that signers fill (FR-03-023) stay as they are.

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-05-050 | Campos offers "Remitente (al enviar)" in the assignee selector beside the roles. Fields assigned to it are sender fields, of type Texto, Fecha, Número or Lista. Firma, Iniciales, Nombre, Fecha de firma and Casilla cannot be assigned to it; Fecha and Número are for sender fields only (signers get Lista too, FR-03-020). | Must |
| FR-05-051 | A sender field has a label (required, up to 60 characters), a key, a required flag and an optional default value. Texto has a max length (up to 1,000) and may be multi-line; Número may have a minimum, a maximum and decimals; Lista has 2 to 20 options. | Must |
| FR-05-052 | The key is a slug of the first label (`fecha-de-inicio`) and keeps its value when the label is renamed, like role keys (FR-05-012). Fields with the same key are one value: placing it on another page shows the value in both places. | Must |
| FR-05-053 | "Usar plantilla" asks only for people. Sender values start as their defaults and are filled in the draft's "Datos del sobre" step (FR-05-060). The sender may leave them empty; the draft is still created. | Must |
| FR-05-054 | On a draft, "Revisar y enviar" lists every sender value with its label and pages, each with a link to it in "Datos del sobre" (FR-05-060); clicking a sender field in Campos edits the same value. An empty required value is a blocking issue (FR-03-040) with a link to it. | Must |
| FR-05-055 | The envelope editor offers the same assignee, so an envelope made without a template can have sender fields too. | Should |
| FR-05-056 | In the ceremony (FRD-04) the signer sees sender values as text printed on the page, marked as filled by the sender. They are not fields: the signer cannot select or change them, and they do not count toward "Finalizar firma". | Must |
| FR-05-057 | Sealing flattens sender values as text at each placement (FR-06-011): Fecha as dd/mm/aaaa, Número with es-PA separators, Lista as the chosen option. | Must |
| FR-05-058 | "Guardar como plantilla" (FR-05-002) keeps sender fields with their labels, keys and defaults, never the envelope's values. | Should |
| FR-05-059 | `createEnvelopeFromTemplate` takes `fields: [{key, value}]`, and FRD-08's public endpoint uses the same keys. An unknown key or an invalid value refuses the whole request and names the key. | Must |
| FR-05-060 | When a draft has sender fields, the envelope editor shows a step "Datos del sobre" between Campos and Revisar y enviar. It is a table like Destinatarios, one row per key in document order: the label (marked when required), the value's input for its type, and the pages it is on. Values are saved as they change, like every step. With no sender fields the step is hidden. | Must |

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
| BR-05-09 | Sender values lock at send with the documents and fields (FR-03-041). After that nobody can change them; a wrong value means voiding the envelope and sending a corrected one. |
| BR-05-10 | Sender field keys are unique within a template and follow the role key format (BR-05-08), in their own namespace. Renaming a label keeps its key; deleting the last field with a key frees it. Up to 100 keys per template, and every placement counts toward the 2,000 fields (BR-05-07). |
| BR-05-11 | The server checks every value against its type, whatever its source (editor, dialog or API): Texto within its max length, Número a decimal within its range, Fecha a calendar date with no time, Lista one of its options. |
| BR-05-12 | Sender values are document content: every recipient sees them on the pages and in the sealed PDF. They never appear in emails, SMS or on the verification page (BR-06-06). |

## Screens and messages

Member copy uses tú (XR-01). Keys go under `templates.*` in `es-PA.json`.

| Screen | Route | What it shows |
| --- | --- | --- |
| Plantillas | /plantillas | Tabs Mis plantillas / Compartidas, search, "Nueva plantilla"; per row: name, "Compartida" badge, "Incompleta" badge, roles, owner, last change, times used; actions Usar, Editar, Duplicar, Compartir, Eliminar |
| Template editor | /plantillas/{id}/editar | The envelope editor's steps (Documentos, Roles, Campos, Mensaje y ajustes) with "Guardar" in place of "Enviar" |
| Usar plantilla | dialog over the list | A table, one row per role: role name, name, email, phone for SMS roles; "Crear borrador" |
| Nuevo sobre | /sobres | A menu: "Subir documentos" or "Desde plantilla" |
| Envelope detail | /sobres/{id} | "Creado desde la plantilla {nombre}" (plain text once the template is deleted) and "Guardar como plantilla" |
| Campos (template and envelope editor) | ?paso=campos | The assignee selector gains "Remitente (al enviar)"; sender fields show their label and key in a neutral colour; placing a key already used says where else it appears |
| Datos del sobre | ?paso=datos | Only when the draft has sender fields: a table with each value's label, input and pages |
| Revisar y enviar | ?paso=revisar | "Datos del sobre": each sender value with its label and pages, each linking to it in "Datos del sobre"; empty required values among the blocking issues |
| Signing ceremony | FRD-04 | Sender values as printed text with a "filled by the sender" hint; not focusable as fields |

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
| `templates.senderFields.assignee` | Remitente (al enviar) |
| `templates.senderFields.title` | Datos del sobre |
| `templates.senderFields.hint` | Los completas tú al crear el sobre. Los firmantes los ven en el documento, pero no pueden cambiarlos. |
| `templates.senderFields.column` | Dato |
| `templates.senderFields.key` | Clave para la API: {clave} |
| `templates.senderFields.sameKey` | Este dato también está en la página {n}. Se completa una sola vez. |
| `templates.senderFields.missing` | Completa "{campo}" antes de enviar. |
| `signing.senderField` | Dato completado por el remitente. |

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
| TemplateField | `template_fields` (changed) | + filledBy (role or sender), key, options, defaultValue, minValue, maxValue, decimals, multiline | roleId is null for sender fields; type gains date, number and dropdown. FR-05-050 to FR-05-052. |
| Field | `fields` (changed) | the same additions; the existing value column holds the sender's value | recipientId is null for sender fields. Locked at send (BR-05-09). |

**GraphQL** (web app): `templates(filter)`, `template(id)`; mutations `createTemplate`, `createTemplateFromEnvelope`, `updateTemplate`, role and field mutations shaped like the envelope editor's, `shareTemplate`, `unshareTemplate`, `duplicateTemplate`, `deleteTemplate`, and `createEnvelopeFromTemplate(templateId, roles: [{key, name, email, phone}])` returning the draft.

For sender fields, `createEnvelopeFromTemplate` also takes `fields: [{key, value}]` (FR-05-059), and `setSenderFieldValues(envelopeId, values: [{key, value}])` edits them on a draft.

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

The send event (FRD-06) also records each sender value (key, label and value), so the audit trail shows what the sender filled. `template.updated` names sender fields among what changed.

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
| AC-05-13 | A template "Contrato laboral" with sender fields Puesto (Texto, on pages 1 and 3), Salario (Número) and Fecha de inicio (Fecha, required) | Ana uses it, lands on "Datos del sobre" and types "Asistente contable", 1200 and 15/01/2027 | the draft shows the job title on pages 1 and 3 and all three values under "Datos del sobre" |
| AC-05-14 | Ana leaves Fecha de inicio empty when using the template | she opens "Revisar y enviar" | sending is blocked with "Completa "Fecha de inicio" antes de enviar." and a link to the value |
| AC-05-15 | The envelope from AC-05-13, sent to Carlos | Carlos opens it to sign | he sees the three values as text he cannot change, and his progress counts only his own fields |
| AC-05-16 | Carlos finishes | the envelope is sealed | the PDF shows the values at every placement, the salary as 1,200.00 (es-PA separators), and the send event lists them |
| AC-05-17 | Ana renamed Puesto to "Cargo" after an API client was built | the client sends `puesto` and `salario: "mil"` | the request is refused naming `salario`; with a valid salary it creates the draft and fills Cargo |
| AC-05-18 | A draft made without a template, with no sender fields | Ana places a Remitente Texto field in Campos | the stepper goes from 4 to 5 steps, with "Datos del sobre" before "Revisar y enviar"; removing the field hides it again |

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

### Sender fields amendment

Six decisions, each with the main alternative; Joel approved all six on 2026-12-15. They follow what the main e-signature products do: [DocuSign pre-fill fields](https://www.docusign.com/blog/common-api-tasks-customize-your-envelopes-pre-fill-fields), [Dropbox Sign "Me (when sending)"](https://help.dropbox.com/integrations/custom-fields-not-populating-dropbox-sign), [Acrobat Sign prefill](https://helpx.adobe.com/sign/using/prefill-forms-field-before-sending.html) and [PandaDoc variables](https://support.pandadoc.com/en/articles/15002199-pre-send-checks). The build follows in two stacked PRs: (1) schema, validation, copy-on-use, API input and sealing; (2) the Remitente assignee, "Datos del sobre" in "Usar plantilla" and "Revisar y enviar", and the ceremony display.

- [x] **Who fills them:** a "Remitente (al enviar)" assignee in Campos, placed like any field. Alternative: {tokens} typed into the PDF's text, which only works with PDFs written for SignaTrak.
- [x] **When required values are enforced:** at send; the draft may hold empty values. Alternative: required in "Usar plantilla", which blocks starting a draft before the data is known.
- [x] **Locked for signers:** signers never change sender values. Alternative: a per-field "the signer may correct it" flag, which can come later.
- [x] **Types:** Texto, Fecha, Número and Lista. Alternative: Casilla and images too.
- [x] **One value per key:** the same key placed twice is filled once. Alternative: every placement is filled separately.
- [x] **Audit:** the send event records each value. Alternative: only the sealed PDF shows them.
- [x] **Where the sender fills values (2026-12-19):** a "Datos del sobre" step in the envelope editor, shared by envelopes made with or without a template. Alternative: inputs in "Usar plantilla", which crowded the dialog and left envelopes made without a template only Revisar to fill them in.

### Open questions

- [ ] Should the public API (FRD-08) see only shared templates, or also private templates of the member who created the API key?
