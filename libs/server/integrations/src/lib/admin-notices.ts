import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import {
  inAppNotifications,
  memberships,
  notifyNotificationsUpdated,
  users,
  type Database,
  type DatabaseExecutor,
} from '@signatrak/server/db';
import { DATABASE, SERVER_ENV, type ServerEnv } from '@signatrak/server/core';
import {
  EMAIL_COLOURS,
  EMAIL_TRANSPORT,
  renderEmail,
  type EmailTransport,
} from '@signatrak/server/notifications';
import { translate, type MessageKey } from '@signatrak/shared/i18n';

/** Integration problems an Owner or Admin must act on (FR-08-006, FR-08-045). */
export type AdminNoticeKind = 'webhook_disabled' | 'api_key_sender_inactive';

const EMAIL_KEY: Record<AdminNoticeKind, string> = {
  webhook_disabled: 'webhookDisabled',
  api_key_sender_inactive: 'apiKeySenderInactive',
};

export interface AdminNotice {
  organizationId: string;
  kind: AdminNoticeKind;
  /** The webhook's URL or the key's name. */
  subject: string;
}

/**
 * FR-08-006, FR-08-045: a bell item for every Owner and Admin, written in the
 * caller's transaction, and an email to each, sent once it commits. Members
 * are addressed as tú.
 */
@Injectable()
export class AdminNotices {
  private readonly logger = new Logger(AdminNotices.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SERVER_ENV) private readonly env: Pick<ServerEnv, 'WEB_ORIGIN'>,
    @Optional() @Inject(EMAIL_TRANSPORT) private readonly email?: EmailTransport,
  ) {}

  /** Adds the bell items in `tx`; returns the emails to send after commit. */
  async record(tx: DatabaseExecutor, notice: AdminNotice): Promise<() => Promise<void>> {
    const admins = await tx
      .select({ userId: users.id, name: users.name, email: users.email })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, notice.organizationId),
          inArray(memberships.role, ['owner', 'admin']),
        ),
      );
    if (admins.length === 0) return async () => undefined;
    await tx.insert(inAppNotifications).values(
      admins.map((a) => ({
        organizationId: notice.organizationId,
        userId: a.userId,
        envelopeId: null,
        kind: notice.kind,
        params: { subject: notice.subject },
      })),
    );
    for (const a of admins) {
      await notifyNotificationsUpdated(tx, {
        organizationId: notice.organizationId,
        userId: a.userId,
      });
    }
    return () => this.sendEmails(notice, admins);
  }

  /** Outside a transaction: records and sends at once. */
  async notify(notice: AdminNotice): Promise<void> {
    const send = await this.db.transaction((tx) => this.record(tx, notice));
    await send();
  }

  private async sendEmails(
    notice: AdminNotice,
    admins: { name: string; email: string }[],
  ): Promise<void> {
    if (!this.email) return;
    const key = EMAIL_KEY[notice.kind];
    const link = `${this.env.WEB_ORIGIN}/organizacion/desarrolladores`;
    for (const admin of admins) {
      const params = { nombre: admin.name, sujeto: notice.subject, enlace: link };
      const subject = translate(`email.integrations.${key}.subject` as MessageKey, params);
      const body = translate(`email.integrations.${key}.body` as MessageKey, params);
      const paragraphs = body.split(/\n{2,}/);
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
      try {
        await this.email.send({ to: admin.email, subject, text: body, html: rendered.html });
      } catch (error) {
        this.logger.error(
          `Admin notice ${notice.kind} for ${notice.organizationId} failed: ${String(error)}`,
        );
      }
    }
  }
}
