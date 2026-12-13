# @signatrak/server/audit

The append-only, hash-chained audit trail (XR-05). `AuditService.record()` runs inside the transaction of the change it records; `verifyAuditChain()` checks a trail for tampering (FRD-06).

Run `pnpm nx test server-audit` to execute its unit tests.
