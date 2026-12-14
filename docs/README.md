# Docs

## Specifications (FRDs)

The MVP is specified as nine FRDs. Copies of the written ones live in [`frd/`](frd/); each file says which claude.ai doc it was exported from. Edit the doc, then re-export the file here.

| FRD    | Module                                                                          | Status in repo                                                   |
| ------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| FRD-00 | [Overview](frd/FRD-00-overview.md): scope, roles, domain model, XR-nn           | Domain model in `libs/server/db`, XR rules applied               |
| FRD-01 | [Accounts and authentication](frd/FRD-01-accounts-and-authentication.md)        | Done; Better Auth + Resend, terms text needs counsel             |
| FRD-02 | [Organizations and teams](frd/FRD-02-organizations-and-teams.md)                | Done; signer-email branding waits on FRD-07, deletion on counsel |
| FRD-03 | [Documents and envelopes](frd/FRD-03-documents-and-envelopes.md)                | Domain rules, list/detail/create, uploads presign                |
| FRD-04 | [Signing ceremony](frd/FRD-04-signing-ceremony.md)                              | Done; consent text needs counsel                                 |
| FRD-05 | Templates                                                                       | Not written yet; table placeholder                               |
| FRD-06 | [Audit trail, sealing and certificate](frd/FRD-06-audit-sealing-certificate.md) | Done; self-issued test seal until an AATL certificate is bought  |
| FRD-07 | [Notifications and emails](frd/FRD-07-notifications-and-emails.md)              | In progress                                                      |
| FRD-08 | Public API and webhooks                                                         | Not written yet; API key / webhook / idempotency tables exist    |

## Other

- [Tech stack decisions](tech-stack.md)
- [Design tokens](design/tokens.json): source for `libs/web/ui/src/styles/tokens.css`
