import {
  EMAIL_COLOURS,
  renderEmail,
  type EmailTransport,
  type RenderedEmail,
} from '@signatrak/server/notifications';
import { translate, type MessageKey, type MessageParams } from '@signatrak/shared/i18n';

/** FRD-01 "Events and audit": every email the account flows send. */
export type AccountEmailKind =
  | 'verify'
  | 'existing'
  | 'reset'
  | 'passwordChanged'
  | 'locked'
  | 'mfaChanged'
  // FRD-02 "Events and audit"
  | 'invitation'
  | 'invitationAccepted'
  | 'roleChanged'
  | 'memberRemoved'
  | 'ownershipTransferred'
  | 'envelopesReassigned';

export interface AccountEmail {
  kind: AccountEmailKind;
  to: { name: string; email: string };
  params: MessageParams;
}

/**
 * Account emails in Spanish (XR-01); members are addressed as tú. HTML and
 * text, in the SignaTrak layout (FR-07-010, FR-07-012).
 */
export function renderAccountEmail(email: AccountEmail): RenderedEmail {
  const params = { nombre: email.to.name, ...email.params };
  const subject = translate(`email.account.${email.kind}.subject` as MessageKey, params);
  const body = translate(`email.account.${email.kind}.body` as MessageKey, params);
  const signature = translate('email.account.signature');
  const { html } = renderEmail(
    {
      subject,
      preheader: subject,
      paragraphs: [...body.split(/\n{2,}/), signature],
      footer: [translate('email.account.footer')],
      linkify: true,
    },
    { colour: EMAIL_COLOURS.brand, logo: null },
  );
  return { subject, html, text: `${body}\n\n${signature}` };
}

/** Sent at once, not queued: Better Auth waits on them (the code to verify an email, a reset link). */
export class AccountEmails {
  constructor(private readonly transport: EmailTransport) {}

  async send(email: AccountEmail): Promise<void> {
    await this.transport.send({ to: email.to.email, ...renderAccountEmail(email) });
  }
}
