import { EMAIL_COLOURS, renderEmail, type EmailTransport } from '@signatrak/server/notifications';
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
 * Renders account emails in Spanish (XR-01); members are addressed as tú. HTML
 * and text, in the SignaTrak layout (FR-07-010, FR-07-012). Sent at once, not
 * queued: Better Auth waits on them (the code to verify an email, a reset link).
 */
export class AccountEmails {
  constructor(private readonly transport: EmailTransport) {}

  async send(email: AccountEmail): Promise<void> {
    const params = { nombre: email.to.name, ...email.params };
    const subject = translate(`email.account.${email.kind}.subject` as MessageKey, params);
    const body = translate(`email.account.${email.kind}.body` as MessageKey, params);
    const paragraphs = [...body.split(/\n{2,}/), translate('email.account.signature')];
    const rendered = renderEmail(
      {
        subject,
        preheader: subject,
        paragraphs,
        footer: [translate('email.account.footer')],
        linkify: true,
      },
      { colour: EMAIL_COLOURS.brand, logo: null },
    );
    await this.transport.send({
      to: email.to.email,
      subject,
      text: `${body}\n\n${translate('email.account.signature')}`,
      html: rendered.html,
    });
  }
}
