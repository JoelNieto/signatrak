import type { EnvelopeRow, RecipientRow } from '@signatrak/server/db';
import type { EnvelopeNotification } from '@signatrak/server/core';
import { translate } from '@signatrak/shared/i18n';

/** A signing request or reminder carrying the signer's personal link. */
export function signingRequest(
  kind: 'signing_request' | 'reminder',
  envelope: EnvelopeRow,
  r: RecipientRow,
  signingUrl: string,
  senderName: string,
): EnvelopeNotification {
  return {
    kind,
    envelopeId: envelope.id,
    envelopeTitle: envelope.title,
    // FR-03-030: the default subject when the sender left it empty.
    subject: envelope.subject ?? translate('send.defaultSubject', { titulo: envelope.title }),
    message: envelope.message,
    senderName,
    to: { recipientId: r.id, name: r.name, email: r.email, phone: r.phone },
    signingUrl,
    expiresAt: envelope.expiresAt,
  };
}
