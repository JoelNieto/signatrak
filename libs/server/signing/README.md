# server-signing

The signer ceremony (FRD-04): link status, one-time codes, signer sessions,
consent, filling and signing fields, finishing and declining. Transports
(`apps/api-rest` `/v1/signing/...`) stay thin over `SigningService`.

Signers have no account: the link token identifies the recipient, and a
verified signer session (cookie) authorizes everything after the code. Every
query is scoped by the recipient's organization and envelope (XR-03), so a
signer can only ever reach their own recipient row and fields (BR-04-06).
