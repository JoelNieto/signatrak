# SignaTrak MVP — FRD-02 Organizations and teams

Dec 14, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-14 (doc revision 14). The doc on claude.ai (https://claude.ai/artifact/UxbdsuePpXcKznDGkJgmoZ) is where it is edited; re-export here when it changes. Approved 2026-12-14.

## Summary and scope

FRD-02 turns the organization that sign-up creates (FRD-01) into a shared workspace: the Owner and Admins invite colleagues, give them a role, remove them, and set the organization's defaults and branding. It builds on the `organizations` and `memberships` tables that already back tenant isolation (XR-03) and on the active-organization session from FRD-01.

**In scope:** inviting members by email and accepting an invitation (new or existing account); the three roles from FRD-00 (Owner, Admin, Member) and changing them; removing a member and handing over their envelopes (BR-03-13); leaving an organization; transferring ownership; creating another organization; organization settings (name, default expiry and reminders for FRD-03, requiring two-step verification for FR-01-023); branding (logo and brand colour) used in the signer ceremony and emails; the organization's member list and pending invitations.

**Out of scope:** sub-teams or groups inside an organization (see Decisions); per-seat billing, plans and limits; SSO and domain-based auto-join; deleting an organization and exporting its data (waits on counsel, see Open questions); API keys and webhooks, which FRD-08 owns even though Admins manage them; template sharing rules (FRD-05).

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-02-01 | Owner | invite my colleagues by email and choose their role | they can send documents for the firm |
| US-02-02 | Invited person | accept the invitation with my existing account or a new one | I join without a second login |
| US-02-03 | Admin | see who is in the organization, their role and when they last signed in | I know who has access |
| US-02-04 | Admin | remove someone who left and hand their open envelopes to a colleague | nothing gets stuck and they lose access at once |
| US-02-05 | Owner | hand ownership to another Admin | the firm keeps control when I leave |
| US-02-06 | Admin | set our default expiry and reminders | every sender starts from the firm's practice |
| US-02-07 | Admin | upload our logo and pick our colour | signers recognise who is asking them to sign |
| US-02-08 | Admin | require two-step verification for everyone | a stolen password is not enough to reach our documents |
| US-02-09 | Member | belong to two organizations and switch between them | I can work for two firms with one account |

## Functional requirements

### Invitations

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-02-001 | "Invitar miembros" takes one or more email addresses (up to 20 at a time) and a role. Each address gets an email with a single-use link valid for 7 days. | Must |
| FR-02-002 | The link opens "Únete a {organización}". Someone without an account creates one there (name and password; the email is the invited one and counts as verified, since they received the link). Someone with an account signs in, and the membership is added to their existing account. | Must |
| FR-02-003 | Accepting makes the new organization active in that session and opens the envelope list. | Must |
| FR-02-004 | Pending invitations are listed with email, role, who invited and when it expires; an Admin can resend (new link, old one stops working) or revoke them. | Must |
| FR-02-005 | Inviting an address that is already a member, or already has a pending invitation, says so instead of sending a second one. | Must |
| FR-02-006 | An invitation can only be accepted by an account with the invited email address. Signed in as someone else, the page explains that and offers to sign out. | Must |

### Members and roles

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-02-010 | "Miembros" lists each member's name, email, role, two-step status and last sign-in, with search by name or email. Every member can see the list; only the Owner and Admins see the actions. | Must |
| FR-02-011 | The Owner and Admins can change a Member to Admin and back. Only the Owner can change another Admin. Nobody changes their own role. | Must |
| FR-02-012 | Removing a member ends their access at their next request (BR-01-10) and asks who takes over their drafts and their sent envelopes that are not finished (BR-03-13). Completed, voided, declined and expired envelopes stay attributed to them. | Must |
| FR-02-013 | A Member or Admin can leave an organization from the member list. The Owner cannot leave until ownership is transferred. | Must |
| FR-02-014 | The Owner can transfer ownership to an Admin. It needs a fresh session (BR-01-07); the old Owner becomes an Admin and both are emailed. | Must |
| FR-02-015 | A removed or departing member who has no organization left sees the FR-01-042 empty state; one with another organization moves to it. | Must |

### Organizations

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-02-020 | A signed-in user can create another organization from the organization switcher; they become its Owner and it becomes active. | Should |
| FR-02-021 | "Configuración de la organización" lets the Owner and Admins change the name, the default expiry (1 to 120 days, default 30; FR-03-031) and the default reminders (on or off, every 1 to 14 days, default 3; FR-03-032). New envelopes start from these; existing ones keep theirs. | Must |
| FR-02-022 | The same screen can require two-step verification for every member (FR-01-023). Members without it are sent to turn it on before reaching the app; the Admin turning it on must have it themselves. | Should |

### Branding

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-02-030 | An Admin can upload a logo (PNG or JPEG, up to 1 MB, at least 200 px wide). It is shown in the signer ceremony header next to the SignaTrak mark (FRD-04) and at the top of emails sent to signers. | Must |
| FR-02-031 | An Admin can pick a brand colour. It is used only for the ceremony header accent and the email header bar, and only if it has 3:1 contrast against white; otherwise the screen explains why and keeps the SignaTrak colour (XR-09). Seal Gold cannot be chosen (XR-13). | Should |
| FR-02-032 | A preview shows the ceremony header and an email header with the current logo and colour before saving. | Should |

## Business rules

| ID | Rule |
| --- | --- |
| BR-02-01 | Every organization has exactly one Owner at all times. Ownership only moves by transfer (FR-02-014); the Owner cannot be removed, demoted or leave. |
| BR-02-02 | Permissions (XR-04). Owner: everything below plus transfer ownership and change Admins. Admin: invite, remove Members, change Members' roles, settings, branding, see all envelopes, reassign envelopes; API keys and webhooks (FRD-08). Member: send and manage own envelopes, see the member list. |
| BR-02-03 | An Admin can only invite as Member or Admin; nobody can invite an Owner. An Admin cannot remove or demote another Admin; only the Owner can. |
| BR-02-04 | An invitation link is a random 32-byte token stored as a hash, single use, valid for 7 days; resending replaces it. Accepting re-checks that the invitation is still pending and that the inviter's organization still exists. |
| BR-02-05 | Invitations are rate-limited: at most 50 invitation emails per organization per day, and 3 resends per invitation. |
| BR-02-06 | Removing a member takes effect on their next request (BR-01-10). Their envelopes are never deleted; drafts and unfinished sent envelopes move to the member the Admin picks, who must be in the organization. The move is recorded in each envelope's audit trail (XR-05). Signers' links keep working. |
| BR-02-07 | Role and membership changes need the actor to still hold the needed role at the time of the request; two Admins acting at once cannot leave the organization without an Owner. |
| BR-02-08 | Settings apply to envelopes created after the change. Sent envelopes keep the expiry and reminders they were sent with. |
| BR-02-09 | A logo is re-encoded on upload (no SVG, metadata stripped) and stored like documents (XR-06), served to signers through short-lived signed URLs or embedded in the email. |
| BR-02-10 | With "require two-step verification" on, a member without it can sign in but only reach the screen that turns it on; API keys are not affected (FRD-08). |

## Screens and messages

Members are addressed as *tú* (XR-01). The organization screens sit inside the sender shell under "Organización"; the invitation page sits outside it, like the FRD-01 account screens.

| Screen | Route | Main actions (es-PA) |
| --- | --- | --- |
| Miembros | `/organizacion/miembros` | "Invitar miembros", "Cambiar rol", "Quitar de la organización", "Salir de la organización" |
| Invitar miembros | dialog | "Enviar invitaciones" |
| Invitaciones pendientes | tab of Miembros | "Reenviar", "Cancelar invitación" |
| Quitar miembro | dialog | "Quitar y transferir sobres" |
| Transferir propiedad | dialog | "Transferir propiedad" |
| Configuración | `/organizacion/configuracion` | "Guardar" |
| Marca | `/organizacion/marca` | "Subir logo", "Guardar" |
| Únete a la organización | `/invitacion/{token}` | "Aceptar invitación", "Crear cuenta y unirme" |
| Crear organización | switcher dialog | "Crear organización" |

Key messages:

| Key | Text |
| --- | --- |
| `org.invite.sent` | Enviamos {n} invitaciones. Vencen en 7 días. |
| `org.invite.alreadyMember` | {email} ya es miembro de la organización. |
| `org.invite.alreadyInvited` | {email} ya tiene una invitación pendiente. Puedes reenviarla. |
| `org.invite.expired` | Esta invitación venció o ya se usó. Pide a quien te invitó que te envíe otra. |
| `org.invite.wrongAccount` | Esta invitación es para {email}. Cierra sesión e ábrela con esa cuenta. |
| `org.remove.confirm` | {nombre} dejará de tener acceso. Sus borradores y sobres en curso pasarán a la persona que elijas. |
| `org.transfer.confirm` | {nombre} será el nuevo propietario. Tú quedarás como administrador. |
| `org.owner.cannotLeave` | Transfiere la propiedad antes de salir de la organización. |
| `org.mfa.required` | Tu organización pide verificación en dos pasos. Actívala para continuar. |
| `org.brand.lowContrast` | Ese color no se lee bien sobre blanco. Elige uno más oscuro. |

## Data model

`organizations` and `memberships` exist (FRD-00) and keep their shape. FRD-02 adds one table and gives `settings` a typed shape.

| Entity | Table | Fields | Notes |
| --- | --- | --- | --- |
| Organization | `organizations` | name, logoStorageKey, brandColour, settings | Exists. `settings` becomes `{ defaultExpiryDays, remindersEnabled, reminderIntervalDays, requireTwoFactor }`, validated in `libs/shared/domain`; missing keys fall back to the FRD-03 defaults. |
| Membership | `memberships` | organizationId, userId, role, createdAt | Exists. Add `invitedBy` (nullable user id). A partial unique index keeps one `owner` per organization (BR-02-01). |
| Invitation | `invitations` (new) | organizationId, email, role, tokenHash, invitedBy, expiresAt, acceptedAt, revokedAt, resendCount | One pending invitation per organization and email (partial unique index where not accepted and not revoked). Scoped by organizationId (XR-03). |

Envelope hand-over changes `envelopes.senderId`; no new column is needed, since the audit trail records the move.

## Events and audit

Organization changes are recorded as account security events (the FRD-01 `security_events` table) for the acting user, with the organization in the payload, and shown to Admins as the organization's activity. Envelope hand-overs also go into each envelope's own audit trail (FRD-06).

| Event | Trigger | Email |
| --- | --- | --- |
| `org.member_invited` | FR-02-001 | Invitation to the invited address |
| `org.invitation_accepted` | FR-02-002 | Inviter is told the person joined |
| `org.invitation_revoked` | FR-02-004 | — |
| `org.role_changed` | FR-02-011 | The member whose role changed |
| `org.member_removed` | FR-02-012 | The removed member |
| `org.member_left` | FR-02-013 | — |
| `org.ownership_transferred` | FR-02-014 | Old and new Owner |
| `org.settings_changed` | FR-02-021, FR-02-022 | — |
| `org.branding_changed` | FR-02-030, FR-02-031 | — |
| `envelope.reassigned` (audit trail) | BR-02-06 | The member who receives the envelopes |

## API surface

The sender app uses GraphQL, like the rest of the app. Every operation takes the Actor and is scoped by its organization (XR-03); a member of another organization gets not-found.

| Kind | Operation | FR |
| --- | --- | --- |
| Query | `organization { id name settings logoUrl brandColour }`, `members(search)`, `invitations` | FR-02-010, FR-02-004, FR-02-021 |
| Mutation | `inviteMembers(emails, role)`, `resendInvitation(id)`, `revokeInvitation(id)` | FR-02-001, FR-02-004 |
| Mutation | `changeMemberRole(userId, role)`, `removeMember(userId, handOverTo)`, `leaveOrganization(handOverTo)`, `transferOwnership(userId)` | FR-02-011..014 |
| Mutation | `createOrganization(name)`, `updateOrganizationSettings(input)`, `updateBranding(colour)` | FR-02-020, FR-02-021, FR-02-031 |
| REST | `POST /v1/organization/logo` (presigned upload, then register) | FR-02-030 |
| REST (public) | `GET /v1/invitations/{token}` (organization name and invited email only) and `POST /v1/invitations/{token}/accept` (signed in, or with name and password to create the account) | FR-02-002, FR-02-006 |

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-02-01 | An Admin of "Notaría Central" | they invite ana@cliente.com as Member | Ana gets an email with a link valid 7 days; the invitation shows as pending |
| AC-02-02 | Ana has no account | she opens the link and sets a name and password | her account exists with the email verified, she is a Member and lands in the envelope list of Notaría Central |
| AC-02-03 | Luis already has an account in another organization | he opens his invitation and signs in | the membership is added to his account and Notaría Central becomes active; his other organization is still in the switcher |
| AC-02-04 | An invitation for ana@cliente.com | someone signed in as luis@cliente.com opens it | it is refused with `org.invite.wrongAccount` and nothing changes |
| AC-02-05 | An invitation that was resent | the first link is opened | it shows `org.invite.expired` |
| AC-02-06 | An Admin | they try to remove or demote another Admin, or the Owner | it is refused; the Owner can do it for an Admin |
| AC-02-07 | Member M with 2 drafts, 1 envelope out for signature and 3 completed | an Admin removes M and picks P | the drafts and the open envelope now belong to P with an audit event each; the 3 completed stay with M; M's next request is refused |
| AC-02-08 | The Owner | they try to leave | it is refused with `org.owner.cannotLeave`; after transferring to an Admin they can leave |
| AC-02-09 | Default expiry set to 15 days | a member creates a new envelope | its expiry starts at 15; an envelope sent before keeps its own |
| AC-02-10 | "Require two-step verification" on | a member without it signs in | they only see the screen to turn it on, with `org.mfa.required` |
| AC-02-11 | A logo and colour saved | a signer opens their link | the ceremony header shows the logo; a colour below 3:1 contrast could not have been saved |
| AC-02-12 | Two Admins | they remove the same Member at the same moment, handing over to different people | one removal succeeds and its hand-over applies; the other gets not-found (BR-02-07) |

## Decisions

Joel approved all nine recommended options on 14 December 2026.

- [x] **Teams:** one level only, the organization. No sub-teams or groups in the MVP; FRD-00's "teams" means the people of one organization. Alternative: named groups inside an organization for envelope visibility and template sharing (adds a table, a picker and a rule to every list query).
- [x] **Invitations:** our own `invitations` table and GraphQL operations, on the tables we already have. Alternative: Better Auth's `organization` plugin (FRD-01 left this open), which brings its own organization, member and invitation tables that every query would then follow.
- [x] **Who manages Admins:** only the Owner promotes or demotes an Admin, or removes one; Admins manage Members. Alternative: Admins manage each other too.
- [x] **Removing a member:** the Admin must pick who takes over drafts and unfinished sent envelopes; finished ones stay with the departed member. Alternative: everything moves to the Owner automatically.
- [x] **More than one organization:** a user can belong to several and create new ones from the switcher (self-serve, like sign-up during the pilot). Alternative: only invitations add organizations.
- [x] **Branding:** logo (PNG/JPEG) and a brand colour, used only in the signer ceremony header and signer emails, with a contrast check. Alternative: logo only, no colour.
- [x] **Require two-step verification:** an organization setting, off by default (FR-01-023). Alternative: leave it for after the MVP.
- [x] **Invitation validity:** 7 days, single use. Alternative: 14 or 30 days.
- [x] **Limits:** no seat limit during the pilot; invitations capped at 50 per organization per day against abuse.

## Open questions

- **Deleting an organization and exporting its data:** how long completed envelopes, audit trails and certificates must be kept under Ley 51 de 2008 and Ley 81 de 2019 decides whether an Owner can delete them at all (XR-14). Needs counsel; until then deletion goes through support.
- **Removing a member who is the only signer still pending on an envelope they sent to themselves:** proposed that the hand-over moves the envelope but the departed member's own signer link keeps working, since signers need no account (FRD-04). Confirm.
- **Invitation email sender name:** "{Nombre} te invitó a {organización} en SignaTrak" from the SignaTrak address, or the organization's name as sender? Proposed: SignaTrak address, inviter's name in the subject.
- **Brand colour in the ceremony:** limited to the header accent here. Should it also tint the primary "Firmar" button? Proposed no, to keep the ceremony's buttons consistent and accessible.
