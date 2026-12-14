# @signatrak/server/notifications

FRD-07 delivery. Envelope services queue notifications through the `Notifier` port inside their own transaction; `QueuedNotifier` writes a `notifications` row and a pg-boss job in that transaction (FR-07-001). The worker (`NotificationDispatcher`) renders each one in Spanish with the organization's branding and sends it through Resend, Mailpit or the log, with retries (FR-07-003).

Run `pnpm nx test server-notifications` for unit tests and `pnpm nx run server-notifications:integration` against PostgreSQL.
