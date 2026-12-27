# Docs

## Specifications (FRDs)

The MVP is specified as ten FRDs. Copies of the written ones live in [`frd/`](frd/); each file says which claude.ai doc it was exported from. Edit the doc, then re-export the file here.

| FRD    | Module                                                                          | Status in repo                                                  |
| ------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| FRD-00 | [Overview](frd/FRD-00-overview.md): scope, roles, domain model, XR-nn           | Domain model in `libs/server/db`, XR rules applied              |
| FRD-01 | [Accounts and authentication](frd/FRD-01-accounts-and-authentication.md)        | Done; Better Auth + Resend, terms text needs counsel            |
| FRD-02 | [Organizations and teams](frd/FRD-02-organizations-and-teams.md)                | Done; deletion waits on counsel                                 |
| FRD-03 | [Documents and envelopes](frd/FRD-03-documents-and-envelopes.md)                | Done; open questions listed in the FRD                          |
| FRD-04 | [Signing ceremony](frd/FRD-04-signing-ceremony.md)                              | Done; consent text needs counsel                                |
| FRD-05 | [Templates](frd/FRD-05-templates.md)                                            | Done, including sender fields (amended 2026-12-15)              |
| FRD-06 | [Audit trail, sealing and certificate](frd/FRD-06-audit-sealing-certificate.md) | Done; self-issued test seal until an AATL certificate is bought |
| FRD-07 | [Notifications and emails](frd/FRD-07-notifications-and-emails.md)              | Done; sending domain DNS and Twilio sender still to set up      |
| FRD-08 | [Public API and webhooks](frd/FRD-08-public-api.md)                             | Done; usage metering waits on billing                           |
| FRD-09 | [Field styling](frd/FRD-09-field-styling.md)                                    | Done; open questions listed in the FRD                          |

## Other

- [Tech stack decisions](tech-stack.md)
- [Design tokens](design/tokens.json): source for `libs/web/ui/src/styles/tokens.css`
