import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  DATABASE,
  SERVER_ENV,
  SigningLinks,
  StorageService,
  type EnvelopeNotification,
  type ServerEnv,
} from '@signatrak/server/core';
import {
  completedArtifacts,
  envelopes,
  notifications,
  organizations,
  recipients,
  users,
  type Database,
  type DatabaseExecutor,
  type EnvelopeRow,
  type NotificationRow,
} from '@signatrak/server/db';
import { fitWithin, pngSize } from '@signatrak/server/pdf';
import { LIMITS, TERMINAL_ENVELOPE_STATUSES } from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';
import {
  PermanentDeliveryError,
  type EmailAttachment,
  type EmailTransport,
} from './email-transport';
import { EMAIL_COLOURS, renderEmail, type EmailBrand, type EmailImage } from './email-layout';
import { envelopeEmail, signerFromHeader } from './envelope-emails';
import { DeliveryTracker } from './delivery-tracker';
import { PayloadCipher } from './payload-crypto';
import type { SmsTransport } from './sms-transport';

export const EMAIL_TRANSPORT = Symbol('EMAIL_TRANSPORT');
export const SMS_TRANSPORT = Symbol('SMS_TRANSPORT');
/** The SignaTrak logo file as a PNG, for the email header (FR-07-012); null leaves it out. */
export const SIGNATRAK_EMAIL_LOGO = Symbol('SIGNATRAK_EMAIL_LOGO');

export interface EmailLogo {
  png: Uint8Array;
  width: number;
  height: number;
}

/** FR-07-011: an organization logo fits in 200 × 80 px. */
const LOGO_BOX = { width: 200, height: 80 };
/** The SignaTrak logo is drawn at 2× for sharp screens and shown at 160 px. */
const SIGNATRAK_LOGO_WIDTH = 160;

/** The SignaTrak logo in the header, referenced as `cid:` (FR-07-012). */
export function signatrakLogoImage(logo: EmailLogo): EmailImage {
  return {
    contentId: 'signatrak-logo',
    alt: 'SignaTrak',
    width: SIGNATRAK_LOGO_WIDTH,
    height: Math.round((logo.height * SIGNATRAK_LOGO_WIDTH) / logo.width),
  };
}

export type DeliveryOutcome = 'sent' | 'dropped' | 'failed' | 'skipped';

/**
 * FR-07-002: sends one queued notification. Rendered at send time from the
 * organization as it is now (BR-07-06). Throws on a temporary failure so
 * pg-boss retries (FR-07-003); a permanent refusal fails at once (FR-07-004).
 */
@Injectable()
export class NotificationDispatcher {
  private readonly logger = new Logger(NotificationDispatcher.name);
  private readonly cipher: PayloadCipher;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVER_ENV)
    private readonly env: Pick<
      ServerEnv,
      'NOTIFICATIONS_KEY' | 'WEB_ORIGIN' | 'EMAIL_FROM_NOTIFICATIONS'
    >,
    private readonly storage: StorageService,
    private readonly links: SigningLinks,
    @Inject(EMAIL_TRANSPORT) private readonly email: EmailTransport,
    @Inject(SMS_TRANSPORT) private readonly sms: SmsTransport,
    @Inject(SIGNATRAK_EMAIL_LOGO) private readonly signatrakLogo: () => Promise<EmailLogo | null>,
    private readonly tracker: DeliveryTracker,
  ) {
    this.cipher = new PayloadCipher(env.NOTIFICATIONS_KEY);
  }

  async deliver(notificationId: string): Promise<DeliveryOutcome> {
    const [row] = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notificationId));
    // Already sent, dropped or failed: a repeated job changes nothing (FR-07-005).
    if (!row || row.status !== 'queued' || !row.payloadEncrypted) return 'skipped';

    const n = revive(this.cipher.decrypt<EnvelopeNotification>(row.id, row.payloadEncrypted));
    try {
      const sent = await this.send(row, n);
      if (sent === 'dropped') {
        await this.finish(row, { status: 'dropped' });
        return 'dropped';
      }
      await this.db.transaction(async (tx) => {
        await this.finish(
          row,
          { status: 'sent', sentAt: new Date(), providerMessageId: sent.providerMessageId },
          tx,
        );
        if (row.channel === 'sms') await this.tracker.smsSent(tx, row);
      });
      return 'sent';
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error).slice(0, 1000);
      if (error instanceof PermanentDeliveryError) {
        // FR-07-004: never retried, and handled like a bounce (FR-07-021).
        this.logger.error(`Notification ${row.id} (${row.kind}) refused: ${message}`);
        await this.db.transaction(async (tx) => {
          await this.tracker.move(tx, row, 'failed', { reason: message });
          await tx
            .update(notifications)
            .set({ attempts: row.attempts + 1 })
            .where(eq(notifications.id, row.id));
        });
        return 'failed';
      }
      await this.db
        .update(notifications)
        .set({ attempts: row.attempts + 1, lastError: message })
        .where(eq(notifications.id, row.id));
      throw error;
    }
  }

  /** FR-07-003: the last retry failed. Operations see it in the error log. */
  async giveUp(notificationId: string): Promise<void> {
    const [row] = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notificationId));
    if (!row || row.status !== 'queued') return;
    this.logger.error(
      `Notification ${row.id} (${row.kind}, envelope ${row.envelopeId}) failed after ${row.attempts} attempts: ${row.lastError ?? 'unknown error'}`,
    );
    await this.db
      .update(notifications)
      .set({ status: 'failed', payloadEncrypted: null })
      .where(and(eq(notifications.id, row.id), eq(notifications.status, 'queued')));
  }

  /** BR-07-01: a final status wipes the payload, links and codes included. */
  private async finish(
    row: NotificationRow,
    change: Partial<Pick<NotificationRow, 'status' | 'sentAt' | 'providerMessageId' | 'lastError'>>,
    exec: DatabaseExecutor = this.db,
  ): Promise<void> {
    await exec
      .update(notifications)
      .set({
        lastError: null,
        ...change,
        attempts: row.attempts + 1,
        payloadEncrypted: null,
      })
      .where(and(eq(notifications.id, row.id), eq(notifications.status, 'queued')));
  }

  private async send(
    row: NotificationRow,
    n: EnvelopeNotification,
  ): Promise<{ providerMessageId: string | null } | 'dropped'> {
    const [envelope] = await this.db
      .select()
      .from(envelopes)
      .where(and(eq(envelopes.id, n.envelopeId), eq(envelopes.organizationId, row.organizationId)));
    if (!envelope) return 'dropped';
    if (await this.isStale(n, envelope)) return 'dropped';

    // BR-07-05: a suppressed address gets nothing but the codes the signer asks for.
    if (
      row.channel === 'email' &&
      n.kind !== 'verification_code' &&
      (await this.tracker.isSuppressed(row.toAddress))
    ) {
      throw new PermanentDeliveryError('suppressed');
    }

    if (row.channel === 'sms' && n.kind === 'verification_code') {
      return this.sms.send({
        to: row.toAddress,
        text: translate('sms.envelope.code', { codigo: n.code }),
      });
    }

    const [organization] = await this.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, envelope.organizationId));
    const [sender] = await this.db
      .select({ name: users.name, email: users.email })
      .from(users)
      .where(eq(users.id, envelope.senderId));
    const senderName = sender?.name ?? organization?.name ?? 'SignaTrak';

    const attachments: EmailAttachment[] = [];
    const sealed = n.kind === 'envelope_completed' ? await this.sealedCopy(envelope) : null;
    if (sealed) attachments.push(sealed);

    const email = envelopeEmail(n, {
      organizationName: organization?.name ?? '',
      senderName,
      appOrigin: this.env.WEB_ORIGIN,
      recipientLink: await this.recipientLink(n, envelope),
      attached: sealed !== null,
    });
    const brand = await this.brand(email.toSigner ? organization : null, attachments);
    const rendered = renderEmail(email.content, brand);

    return this.email.send({
      ...(email.toSigner
        ? {
            from: signerFromHeader(senderName, this.env.EMAIL_FROM_NOTIFICATIONS),
            ...(sender?.email ? { replyTo: sender.email } : {}),
          }
        : { from: `SignaTrak <${this.env.EMAIL_FROM_NOTIFICATIONS}>` }),
      to: row.toAddress,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      attachments,
      idempotencyKey: `notification-${row.id}`,
    });
  }

  /**
   * BR-07-04: a signing request or reminder whose link was revoked before it
   * went out (correction, void), or whose signer already finished, is dropped.
   */
  private async isStale(n: EnvelopeNotification, envelope: EnvelopeRow): Promise<boolean> {
    if (n.kind !== 'signing_request' && n.kind !== 'reminder') return false;
    if (TERMINAL_ENVELOPE_STATUSES.includes(envelope.status)) return true;
    const claims = this.links.parse(n.signingUrl.split('/').pop() ?? '');
    if (!claims) return true;
    const [recipient] = await this.db
      .select({ tokenVersion: recipients.tokenVersion, status: recipients.status })
      .from(recipients)
      .where(and(eq(recipients.id, claims.recipientId), eq(recipients.envelopeId, envelope.id)));
    return (
      !recipient ||
      recipient.tokenVersion !== claims.tokenVersion ||
      recipient.status === 'signed' ||
      recipient.status === 'declined'
    );
  }

  /** FR-07-031: a recipient's own link, rebuilt now so a correction is respected. */
  private async recipientLink(
    n: EnvelopeNotification,
    envelope: EnvelopeRow,
  ): Promise<string | null> {
    const recipientId = 'recipientId' in n.to ? n.to.recipientId : undefined;
    if (!recipientId) return null;
    const [recipient] = await this.db
      .select({ id: recipients.id, tokenVersion: recipients.tokenVersion })
      .from(recipients)
      .where(and(eq(recipients.id, recipientId), eq(recipients.envelopeId, envelope.id)));
    if (!recipient) return null;
    const url = this.links.linkFor(recipient.id, recipient.tokenVersion).url;
    // FR-07-031: the completed email opens the completed copy page, not the ceremony.
    return n.kind === 'envelope_completed' ? `${url}/copia` : url;
  }

  /** FR-07-030: the sealed PDF as an attachment when it is 10 MB or smaller. */
  private async sealedCopy(envelope: EnvelopeRow): Promise<EmailAttachment | null> {
    const [artifact] = await this.db
      .select({ key: completedArtifacts.sealedPdfStorageKey })
      .from(completedArtifacts)
      .where(eq(completedArtifacts.envelopeId, envelope.id));
    if (!artifact) return null;
    const bytes = await this.storage.getObject(artifact.key);
    if (!bytes || bytes.length > LIMITS.completedCopyAttachmentMaxBytes) return null;
    return {
      filename: pdfFileName(envelope.title),
      content: bytes,
      contentType: 'application/pdf',
    };
  }

  /**
   * FR-07-011, FR-07-012: the organization's logo and colour for signers when
   * it has them; SignaTrak's logo and colour otherwise. Logos travel as inline
   * attachments, added to `attachments`.
   */
  private async brand(
    organization: {
      name: string;
      logoStorageKey: string | null;
      brandColour: string | null;
    } | null,
    attachments: EmailAttachment[],
  ): Promise<EmailBrand> {
    const colour = organization?.brandColour ?? EMAIL_COLOURS.brand;
    if (organization?.logoStorageKey) {
      const png = await this.storage.getObject(organization.logoStorageKey);
      const size = png ? pngSize(png) : null;
      if (png && size) {
        attachments.push({
          filename: 'logo.png',
          content: png,
          contentType: 'image/png',
          contentId: 'organization-logo',
        });
        return {
          colour,
          logo: {
            contentId: 'organization-logo',
            alt: organization.name,
            ...fitWithin(size, LOGO_BOX),
          },
        };
      }
    }
    const logo = await this.signatrakLogo();
    if (!logo) return { colour, logo: null };
    const image = signatrakLogoImage(logo);
    attachments.push({
      filename: 'signatrak.png',
      content: logo.png,
      contentType: 'image/png',
      contentId: image.contentId,
    });
    return { colour, logo: image };
  }
}

/** JSON turned the dates into strings. */
function revive(n: EnvelopeNotification): EnvelopeNotification {
  if ('expiresAt' in n && n.expiresAt) return { ...n, expiresAt: new Date(n.expiresAt) };
  return n;
}

/** "Contrato de arriendo.pdf", with characters mail clients choke on removed. */
export function pdfFileName(title: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return `${safe || 'documento'}.pdf`;
}
