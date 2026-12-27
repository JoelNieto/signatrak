import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { envelopes, recipients, type AuditEventRow, type Database } from '@signatrak/server/db';
import { DATABASE, type Actor } from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import { isUuid, toCsv } from '@signatrak/shared/domain';
import { formatDateTime, isMessageKey, translate } from '@signatrak/shared/i18n';
import { canManage } from './envelope-access';
import { visibleTo } from './envelope-filters';
import { baseName } from './sealed-files.service';

export interface AuditCsv {
  fileName: string;
  csv: string;
}

/** FR-06-006: an envelope's audit trail as a CSV file. */
@Injectable()
export class AuditExportService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /** For those who see the Auditoría section: the sender, Admins and Owners (FR-06-004, XR-04). */
  async csv(actor: Actor, envelopeId: string): Promise<AuditCsv> {
    if (!isUuid(envelopeId)) throw new NotFoundException();
    const [envelope] = await this.db
      .select()
      .from(envelopes)
      .where(and(visibleTo(actor), eq(envelopes.id, envelopeId)));
    if (!envelope) throw new NotFoundException(); // other tenants look like not found (XR-03)
    if (!canManage(actor, envelope)) throw new ForbiddenException();

    const [events, people] = await Promise.all([
      this.audit.list(envelope.organizationId, envelope.id),
      this.db
        .select({ id: recipients.id, name: recipients.name })
        .from(recipients)
        .where(
          and(
            eq(recipients.organizationId, envelope.organizationId),
            eq(recipients.envelopeId, envelope.id),
          ),
        ),
    ]);
    return {
      fileName: translate('audit.csv.fileName', { titulo: baseName(envelope.title) }),
      csv: auditTrailCsv(events, new Map(people.map((p) => [p.id, p.name]))),
    };
  }
}

/**
 * Oldest first, the order of the hash chain. The hashes, the exact UTC time and
 * the details as stored let a third party follow the chain (XR-05).
 */
export function auditTrailCsv(
  events: readonly AuditEventRow[],
  recipientNames: ReadonlyMap<string, string>,
): string {
  const header = [
    translate('audit.csv.number'),
    translate('audit.csv.panamaTime'),
    translate('audit.csv.utcTime'),
    translate('audit.csv.event'),
    translate('audit.csv.type'),
    translate('audit.csv.actor'),
    translate('audit.csv.actorEmail'),
    translate('audit.csv.recipient'),
    translate('audit.csv.ip'),
    translate('audit.csv.device'),
    translate('audit.csv.details'),
    translate('audit.csv.previousHash'),
    translate('audit.csv.hash'),
  ];
  const rows = events.map((e, i) => {
    const actor = e.actor as { kind?: string; name?: string; email?: string };
    const payload = (e.payload ?? {}) as Record<string, unknown>;
    const recipientId = payload['recipientId'];
    const label = `audit.${e.type}`;
    return [
      i + 1,
      formatDateTime(e.occurredAt),
      e.occurredAt.toISOString(),
      isMessageKey(label) ? translate(label) : e.type,
      e.type,
      actor.name ?? actorLabel(actor.kind),
      actor.email ?? null,
      typeof recipientId === 'string' ? (recipientNames.get(recipientId) ?? null) : null,
      e.ip,
      e.userAgent,
      JSON.stringify(payload),
      e.previousHash,
      e.hash,
    ];
  });
  return toCsv([header, ...rows]);
}

function actorLabel(kind: string | undefined): string | null {
  if (kind === 'api') return translate('audit.actor.api');
  return kind === 'system' ? translate('audit.actor.system') : null;
}
