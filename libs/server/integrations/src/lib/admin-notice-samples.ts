import type { EmailSample } from '@signatrak/server/notifications';
import { renderAdminNotice, type AdminNoticeKind } from './admin-notices';

/** FR-07-016: every notice to Owners and Admins with sample data. */
export function adminNoticeSamples(origin: string): EmailSample[] {
  const subjects: Record<AdminNoticeKind, string> = {
    webhook_disabled: 'https://api.ejemplo.com/webhooks/signatrak',
    api_key_sender_inactive: 'Integración de nómina',
  };
  return (Object.keys(subjects) as AdminNoticeKind[]).map((kind) => ({
    id: `integrations.${kind}`,
    ...renderAdminNotice({ kind, subject: subjects[kind] }, 'Ana Pérez', origin),
  }));
}
