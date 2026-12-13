# Docs

## Specifications (FRDs)

The MVP is specified as nine FRDs. They live as SignaTrak docs on claude.ai (owner access).

| FRD    | Module                                                                                           | Status in repo                                                |
| ------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| FRD-00 | [Overview](https://claude.ai/artifact/KVmFc1CmQV962TbhM1mxcw): scope, roles, domain model, XR-nn | Domain model in `libs/server/db`, XR rules applied            |
| FRD-01 | Accounts and authentication                                                                      | Not written yet; dev actor headers stand in                   |
| FRD-02 | Organizations and teams                                                                          | Not written yet; tables exist                                 |
| FRD-03 | [Documents and envelopes](https://claude.ai/artifact/GqruLwkJLeuAnV5Ue7V8vN)                     | Domain rules, list/detail/create, uploads presign             |
| FRD-04 | Signing ceremony                                                                                 | Not written yet; route placeholder                            |
| FRD-05 | Templates                                                                                        | Not written yet; table placeholder                            |
| FRD-06 | Audit trail, sealing and certificate                                                             | Not written yet; tables exist                                 |
| FRD-07 | Notifications                                                                                    | Not written yet                                               |
| FRD-08 | Public API and webhooks                                                                          | Not written yet; API key / webhook / idempotency tables exist |

## Other

- [Tech stack decisions](tech-stack.md)
- [Design tokens](design/tokens.json): source for `libs/web/ui/src/styles/tokens.css`
