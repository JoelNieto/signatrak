# SignaTrak MVP — FRD-01 Accounts and authentication

Dec 13, 2026 · Joel Nieto

> Exported from the SignaTrak MVP spec docs on 2026-12-14 (doc revision 31). The doc on claude.ai (https://claude.ai/artifact/8vMhLFVQZP9Hmzx31MynUw) is where it is edited; re-export here when it changes. Approved 2026-12-13.

## Summary and scope

This module gives members a real account: sign-up, email verification, sign-in, password reset, an optional second factor (TOTP), sessions they can see and end, and a profile with a saved signature. It is built on Better Auth, with Resend sending the emails (Decisions). It replaces the development-only `x-dev-*` headers in `ActorGuard`, which refuse every request in production today. It follows the conventions, roles and cross-cutting requirements (XR-nn) in FRD-00.

**In scope:** self-serve sign-up that creates the member's first organization (as Owner); email verification; sign-in with email and password; optional TOTP with recovery codes; password reset; server-side sessions in an HttpOnly cookie for the web app and GraphQL (HTTP and WebSocket); choosing the active organization when a user belongs to more than one; profile (name, password, saved signature); the account security events.

**Out of scope:** inviting members, roles and member management (FRD-02); API keys and API-client authentication (FRD-08); sign-in with Google or Microsoft (see Decisions); SSO/SAML; account deletion and data export requests (after counsel confirms Ley 81 duties, see Open questions); signers, who never need an account (FRD-04).

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-01-01 | Office administrator | create an account and my firm's organization in a couple of minutes | I can send my first envelope today |
| US-01-02 | Member | sign in with my email and password, and stay signed in on my own computer | I don't log in every time I open SignaTrak |
| US-01-03 | Member | reset my password from an email when I forget it | I am never locked out for good |
| US-01-04 | Member handling contracts | add a code from an authenticator app to my sign-in | a stolen password alone can't open my account |
| US-01-05 | Member | see where I am signed in and sign out other devices | I can react if I lose a laptop |
| US-01-06 | Member of two firms | switch between my organizations | I send each envelope from the right firm |
| US-01-07 | Member who also signs | save my signature in my profile | I don't draw it again for every envelope (FR-04-033) |

## Functional requirements

### Sign-up and email verification

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-01-001 | "Crear cuenta" asks for name, work email, password and organization name, plus acceptance of the terms and privacy notice. It creates the user, the organization and an Owner membership in one step (FRD-02 owns everything after that). | Must |
| FR-01-002 | A 6-digit code and a link are emailed to verify the address. Either one verifies it; the code is for opening the email on another device. | Must |
| FR-01-003 | No session exists until the email is verified (Better Auth requireEmailVerification). Signing in with an unverified address sends a new code and opens the code screen, which offers "Reenviar correo". | Must |
| FR-01-004 | Signing up with an email that already has an account shows the same "check your email" screen and emails that address a sign-in link instead, so sign-up never reveals who has an account. | Must |

### Sign-in and sessions

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-01-010 | "Iniciar sesión" takes email and password. A wrong email and a wrong password give the same message (BR-01-04). | Must |
| FR-01-011 | A successful sign-in creates a Better Auth session in the database and sets its token as an HttpOnly, Secure, SameSite=Lax cookie signed with `BETTER_AUTH_SECRET`. | Must |
| FR-01-012 | The session authenticates the GraphQL API over HTTP and WebSocket and the member REST endpoints. `ActorGuard` resolves the Actor from it (user, active organization, role from `memberships`); the `x-dev-*` headers are removed. | Must |
| FR-01-013 | Sessions expire after the idle and absolute limits in BR-01-06. "Mantener la sesión iniciada" chooses the long limits; otherwise the session ends when the browser closes. | Must |
| FR-01-014 | "Sesiones activas" in the profile lists each session's device, approximate place (from IP), sign-in time and last activity, and lets the member end any of them or all except the current one. | Should |
| FR-01-015 | "Cerrar sesión" ends the current session on the server, not only the cookie. | Must |
| FR-01-016 | Requests to the auth endpoints and every state-changing request are refused unless their Origin is `WEB_ORIGIN` (Better Auth `trustedOrigins`, plus the same check in GraphQL). | Must |

### Second factor (TOTP)

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-01-020 | A member can turn on a second factor with any authenticator app: scan a QR code, confirm one code, then download 10 single-use recovery codes. | Must |
| FR-01-021 | With a second factor on, sign-in asks for a 6-digit code or a recovery code after the password. A recovery code works once. | Must |
| FR-01-022 | Turning the second factor off, or making new recovery codes, needs the password and a current code. | Must |
| FR-01-023 | An organization can require a second factor for its members (setting in FRD-02). This FRD provides the check: such a member is sent to set it up before reaching the app. | Should |

### Password reset and change

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-01-030 | "¿Olvidaste tu contraseña?" emails a single-use reset link valid for 30 minutes. The screen says the same thing whether or not the email has an account. | Must |
| FR-01-031 | Setting a new password through the link ends every session of that user and, if a second factor is on, still asks for it before signing in. | Must |
| FR-01-032 | Changing the password from the profile asks for the current one and ends every other session. | Must |
| FR-01-033 | Every password change and reset is announced by email to the account's address, with a link to secure the account if it was not them. | Must |

### Organizations in the session

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-01-040 | The session holds an active organization. A user with one membership never sees a choice; with several, the last one used opens and the header offers "Cambiar de organización". | Must |
| FR-01-041 | Every request is scoped by the active organization (XR-03). Switching re-checks the membership, so a removed member cannot keep acting in that organization. | Must |
| FR-01-042 | A user whose memberships were all removed can still sign in, and sees an empty state explaining that they need an invitation. | Should |

### Profile

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-01-050 | "Mi perfil" lets the member change their name. Changing the email address verifies the new address first and notifies the old one. | Must |
| FR-01-051 | A member can save one signature and one set of initials, drawn, typed or uploaded with the same pad as the ceremony (FRD-04), and use them when signing from the app (FR-04-033). | Should |

## Business rules

| ID | Rule |
| --- | --- |
| BR-01-01 | Passwords are 12 to 128 characters, any characters including spaces, with no other composition rules and no forced expiry. A password found in breached-password data (Have I Been Pwned), or equal to the email or organization name, is refused (NIST SP 800-63B rev. 4). |
| BR-01-02 | Passwords are hashed with Better Auth's default, scrypt (memory-hard, salted, accepted by OWASP). Changing the algorithm later re-hashes on the next sign-in. |
| BR-01-03 | Emails are compared trimmed and lower-cased. One account per email address. |
| BR-01-04 | Sign-in, password reset and sign-up never reveal whether an email has an account: same message, similar response time. |
| BR-01-05 | Better Auth's rate limiter, stored in the database so it holds across instances, allows 20 requests per IP per minute on `/v1/auth/*` and 3 per minute on sign-in for one IP. On top of it, after 5 wrong passwords for one account in 15 minutes that account waits 15 minutes and its owner is emailed; a correct password during the wait is still refused. |
| BR-01-06 | Sessions end after 12 hours without activity, or 30 days in total when "Mantener la sesión iniciada" is on; without it, the cookie ends when the browser closes. A new session token is issued on sign-in, on passing the second factor and on switching organization. |
| BR-01-07 | Sensitive actions (change password or email, second factor on/off, new backup codes, and in FRD-02/08 transferring ownership and creating API keys) need a fresh session: signed in, or password confirmed, in the last 10 minutes (Better Auth `freshAge`). |
| BR-01-08 | Email codes and reset links are single-use, valid 30 minutes, and a new one cancels the previous. At most 5 emails of each kind per address per hour. |
| BR-01-09 | TOTP follows RFC 6238 (6 digits, 30 s). The TOTP secret and the backup codes are stored encrypted with `BETTER_AUTH_SECRET`; the secret comes from the environment and is required in production. |
| BR-01-10 | A session only acts in an organization the user is a member of at the time of the request (XR-03, XR-04). Removing a membership takes effect on the next request. |

## Screens and messages

Members are addressed as *tú* (XR-01). The account screens sit outside the sender shell, like the signer ceremony, and load without the dashboard bundle.

| Screen | Route | Main actions (es-PA) |
| --- | --- | --- |
| Crear cuenta | `/crear-cuenta` | "Crear cuenta" |
| Verifica tu correo | `/verificar-correo` | "Verificar", "Reenviar correo" |
| Iniciar sesión | `/iniciar-sesion` | "Iniciar sesión", "¿Olvidaste tu contraseña?" |
| Código de seguridad | `/iniciar-sesion/codigo` | "Continuar", "Usar un código de recuperación" |
| Restablecer contraseña | `/restablecer` | "Enviar enlace", "Guardar contraseña" |
| Mi perfil | `/perfil` | "Guardar", "Cambiar contraseña", "Activar verificación en dos pasos", "Cerrar las demás sesiones" |
| Header | sender shell | "Cambiar de organización", "Cerrar sesión" |

Key messages:

| Key | Text |
| --- | --- |
| `auth.signIn.failed` | Correo o contraseña incorrectos. |
| `auth.signIn.locked` | Demasiados intentos. Espera {minutos} minutos o restablece tu contraseña. |
| `auth.signUp.checkEmail` | Te enviamos un correo a {email}. Abre el enlace o escribe el código para continuar. |
| `auth.verify.banner` | Verifica tu correo para poder enviar sobres. |
| `auth.reset.sent` | Si hay una cuenta con ese correo, te enviamos un enlace para restablecer la contraseña. Vence en 30 minutos. |
| `auth.password.tooShort` | Usa al menos 12 caracteres. Una frase fácil de recordar funciona bien. |
| `auth.password.breached` | Esta contraseña apareció en filtraciones de datos. Elige otra. |
| `auth.mfa.prompt` | Escribe el código de 6 dígitos de tu aplicación de autenticación. |
| `auth.mfa.recoveryHint` | Guarda estos códigos en un lugar seguro. Cada uno sirve una sola vez. |
| `auth.session.expired` | Tu sesión terminó. Inicia sesión de nuevo para continuar. |
| `auth.noOrganization` | Ya no perteneces a ninguna organización. Pide a un administrador que te invite. |

## Data model

FRD-00 already defines User (email, name, password hash, MFA, saved signature), and the `users` table exists with those columns. Better Auth needs its own user, account, session and verification models; they are mapped onto our tables and naming.

| Entity | Table | Key fields | Change |
| --- | --- | --- | --- |
| User | `users` | id, email, name, emailVerified, image, savedSignature, twoFactorEnabled, lastOrganizationId | Exists; mapped as Better Auth's user model. `email_verified_at` becomes the boolean `email_verified` it expects; `mfa_enabled` becomes `two_factor_enabled`; `password_hash` and `mfa_secret_encrypted` move to the tables below and are dropped. |
| Account | `accounts` | id, userId, providerId (`credential`), accountId, password | New (Better Auth). Holds the password hash; later also Google or Microsoft links. |
| MemberSession | `member_sessions` | id, userId, token, expiresAt, ipAddress, userAgent, activeOrganizationId, createdAt, updatedAt | New (Better Auth's session model, plus `activeOrganizationId`). |
| Verification | `verifications` | id, identifier, value, expiresAt | New (Better Auth). Email codes and reset links. |
| TwoFactor | `two_factors` | id, userId, secret, backupCodes | New (`two-factor` plugin); both values encrypted (BR-01-09). |
| SecurityEvent | `security_events` | id, userId, type, ip, userAgent, payload, occurredAt | New, append-only (Events and audit). |

All ids stay UUIDs (Better Auth `generateId: "uuid"`), and the Drizzle schema stays the single source: `pnpm db:generate` produces the migration, not Better Auth's CLI.

Passwords are stored only as scrypt hashes, and the TOTP secret and backup codes only encrypted. Session tokens, email codes and reset tokens are random, short-lived values that Better Auth stores as issued; the cookie carrying the session token is signed.

## Events and audit

Account events are not envelope events, so they do not join an envelope's hash chain (FRD-06). They go to a new append-only `security_events` table (userId, type, ip, userAgent, payload, occurredAt), kept 1 year, which the member sees as "Actividad de seguridad" in the profile and support can read when helping with a locked account.

| Event | Trigger | Email to the member |
| --- | --- | --- |
| `account.created` | FR-01-001 | Verification email |
| `account.email_verified` | FR-01-002 | — |
| `session.signed_in` | FR-01-011 | Only from a device not seen in the last 90 days: "Nuevo inicio de sesión" |
| `session.sign_in_failed` | FR-01-010 | On lockout only (BR-01-05) |
| `session.signed_out` / `session.ended` | FR-01-015, FR-01-014 | — |
| `password.reset_requested` / `password.changed` | FR-01-030..032 | Yes (FR-01-033) |
| `mfa.enabled` / `mfa.disabled` / `mfa.recovery_used` / `mfa.recovery_regenerated` | FR-01-020..022 | Yes |
| `email.changed` | FR-01-050 | To the old and the new address |
| `organization.switched` | FR-01-040 | — |

Passwords, codes and secrets never appear in a payload.

## API surface

Better Auth's handler is mounted in `api-rest` at `/v1/auth/*` (base path `/v1/auth`), so every call that sets or clears the cookie goes through it; the web app uses Better Auth's client for these. Both API apps read the same cookie (same origin through the web app's proxy) with `auth.api.getSession()`. Profile reads and our own additions are GraphQL like the rest of the app.

| Kind | Operation | Purpose |
| --- | --- | --- |
| Better Auth | `POST /v1/auth/sign-up/email`, with `organizationName` checked in a `before` hook; the user-create database hook creates the organization and Owner membership | FR-01-001 |
| Better Auth | `email-otp` send and verify, plus the verification link | FR-01-002 |
| Better Auth | `POST /v1/auth/sign-in/email`; answers `twoFactorRedirect` when a second factor follows | FR-01-010 |
| Better Auth | `two-factor`: enable, get TOTP URI, verify TOTP, verify backup code, generate backup codes, disable | FR-01-020..022 |
| Better Auth | `POST /v1/auth/sign-out`, list sessions, revoke session, revoke other sessions | FR-01-014, FR-01-015 |
| Better Auth | request password reset, reset password, change password (with `revokeOtherSessions`), change email | FR-01-030..032, FR-01-050 |
| REST (ours) | `POST /v1/session/organization` with `{ organizationId }` | FR-01-040; checks the membership and stores it on the session; a non-member gets 404 (XR-03) |
| GraphQL | `me { id name email emailVerified twoFactorEnabled organizations { id name role } activeOrganization }` | Shell, header, switcher |
| GraphQL | `updateProfile`, `saveSignature`, `securityEvents` | FR-01-050, FR-01-051, Events |

Resend sends every email above from Better Auth's `sendVerificationOTP`, `sendResetPassword` and `sendChangeEmailVerification` callbacks, in Spanish (XR-01).

Every `/v1/auth` endpoint is rate-limited (BR-01-05) and refuses a cross-site Origin (FR-01-016).

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-01-01 | A visitor | they create an account for "Notaría Central" | a user, an organization and an Owner membership exist, a verification email is sent, and after entering the code they land in the app |
| AC-01-02 | An unverified account | they try to sign in | no session is created; a new code is emailed and the code screen opens |
| AC-01-03 | An existing account's email | someone signs up with it | the screen is identical to a new sign-up and the owner receives a sign-in link, not a second account |
| AC-01-04 | A member | they sign in with a wrong password, then a wrong email | both show `auth.signIn.failed` |
| AC-01-05 | One account | 5 wrong passwords in 15 minutes | the 6th attempt, even with the right password, shows `auth.signIn.locked` and the owner is emailed |
| AC-01-06 | A member with a second factor | they enter the right password | no session is usable until a valid code; a code reused within its window is refused |
| AC-01-07 | A member | they use a recovery code | it works once; a second use is refused and `mfa.recovery_used` is recorded |
| AC-01-08 | A member signed in on two devices | they reset the password by email | both sessions end and the new password works |
| AC-01-09 | A member of organizations A and B with B active | they request an envelope of A by id | it is not found (XR-03) |
| AC-01-10 | An Admin removes a member while they are signed in | the member's next request | is refused and they see `auth.noOrganization` (or their other organization) |
| AC-01-11 | A session idle for 12 hours | the member clicks anything | they are sent to sign in with `auth.session.expired`, and return to the same page after |
| AC-01-12 | A page on another origin | it posts to `/v1/auth/sign-out` with the member's cookie | the request is refused (FR-01-016) |
| AC-01-13 | Production | any request carries `x-dev-user-id` | it is ignored; only a session authenticates |
| AC-01-14 | The database | its tables are read | passwords appear only as scrypt hashes and TOTP secrets and backup codes only encrypted |

## Decisions

Decided by Joel on 13/12/2026; the spec above follows them.

- [x] **Authentication library:** Better Auth (Joel, 13/12/2026), currently 1.7. It runs inside `api-rest` through its Node handler, on our PostgreSQL through the Drizzle adapter, with the plugins `two-factor`, `email-otp`, `haveibeenpwned` and `custom-session`. NestJS wiring: the handler is mounted directly with `toNodeHandler` before the JSON body parser, and `ActorGuard` reads the session through a small `SessionAuthenticator` port, so no community Nest module is needed.
- [x] **Email service:** Resend (Joel, 13/12/2026). Every account email goes through Resend from a verified sending domain; the envelope emails behind the `Notifier` port move to Resend as well, in FRD-07.
- [x] **Who can create an account:** self-serve sign-up during the pilot (Joel, 13/12/2026), revisited before general launch.
- [x] **Organizations and memberships:** keep our own `organizations` and `memberships` tables, which already back XR-03 in every query, and keep only the active organization on Better Auth's session. Whether FRD-02 adopts Better Auth's `organization` plugin for invitations is decided there. Alternative: move organizations to the plugin now (it brings its own member and invitation tables, and every query would follow).
- [x] **Minimum password length:** 12 characters (Better Auth's default is 8), plus the breached-password check. NIST asks for 15 when the password is the only factor.
- [x] **Breached-password check:** Better Auth's `haveibeenpwned` plugin, which sends only the first 5 characters of the password's SHA-1 hash to the Have I Been Pwned range API.
- [x] **Second factor:** optional for every member in the MVP, with an organization setting to require it (FRD-02). Alternative: required for Owners and Admins from day one.
- [x] **Google and Microsoft sign-in:** after the MVP; with Better Auth it is a configuration change plus registering the app with each provider.
- [x] **Session length:** 12 hours idle, and 30 days with "Mantener la sesión iniciada" (BR-01-06).

## Open questions

- [ ] Terms of service and privacy notice text accepted at sign-up (FR-01-001): needs counsel, like the FRD-04 consent wording.
- [ ] Ley 81 de 2019 rights to access, correct and delete account data: how account deletion interacts with retained envelopes (XR-14). To confirm with counsel before launch; not built in this FRD.
