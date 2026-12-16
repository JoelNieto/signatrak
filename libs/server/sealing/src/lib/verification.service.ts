import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, type SQL } from 'drizzle-orm';
import {
  completedArtifacts,
  documents,
  envelopes,
  organizations,
  recipients,
  type Database,
} from '@signatrak/server/db';
import { DATABASE } from '@signatrak/server/core';
import { AuditService } from '@signatrak/server/audit';
import {
  formatVerificationCode,
  maskEmail,
  normalizeSealVerificationCode,
} from '@signatrak/shared/domain';

/**
 * FR-06-053: everything a public lookup may show. BR-06-06: no full emails,
 * IPs, field values, documents or audit details.
 */
export interface VerificationResult {
  verificationCode: string;
  envelopeTitle: string;
  organizationName: string;
  completedAt: Date;
  sealedAt: Date;
  /** FR-06-013: the sealed PDF's SHA-256. */
  finalHash: string;
  documentNames: string[];
  signers: { name: string; email: string }[];
  /** FR-06-005: the audit chain is checked on every lookup. */
  chainIntact: boolean;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/**
 * FR-06-052..055: the public verification page's lookups, by code or by the
 * hash of a PDF the visitor picked. A wrong code and a missing envelope give
 * the same answer (BR-06-05). Lookups are logged here, never as envelope
 * events, so checking a file does not change the evidence.
 */
@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async byCode(input: string): Promise<VerificationResult | null> {
    const code = normalizeSealVerificationCode(input);
    const result = code ? await this.lookup(eq(completedArtifacts.verificationCode, code)) : null;
    this.logger.log(`verify by=code found=${result !== null}`);
    return result;
  }

  async byHash(input: string): Promise<VerificationResult | null> {
    const sha256 = input.trim().toLowerCase();
    const result = SHA256_HEX.test(sha256)
      ? await this.lookup(eq(completedArtifacts.finalHash, sha256))
      : null;
    this.logger.log(`verify by=hash found=${result !== null}`);
    return result;
  }

  private async lookup(where: SQL): Promise<VerificationResult | null> {
    const [row] = await this.db
      .select({
        artifact: completedArtifacts,
        title: envelopes.title,
        status: envelopes.status,
        completedAt: envelopes.completedAt,
        livemode: envelopes.livemode,
        organizationName: organizations.name,
      })
      .from(completedArtifacts)
      .innerJoin(
        envelopes,
        and(
          eq(envelopes.id, completedArtifacts.envelopeId),
          eq(envelopes.organizationId, completedArtifacts.organizationId),
        ),
      )
      .innerJoin(organizations, eq(organizations.id, completedArtifacts.organizationId))
      .where(where);
    // BR-06-07: only completed envelopes carry a code. BR-08-06: test
    // envelopes never verify, so they look like an unknown code.
    if (!row || row.status !== 'completed' || !row.livemode) return null;
    const { organizationId, envelopeId } = row.artifact;

    const [docs, signers, chain] = await Promise.all([
      this.db
        .select({ name: documents.name })
        .from(documents)
        .where(
          and(eq(documents.organizationId, organizationId), eq(documents.envelopeId, envelopeId)),
        )
        .orderBy(asc(documents.order)),
      this.db
        .select({ name: recipients.name, email: recipients.email })
        .from(recipients)
        .where(
          and(
            eq(recipients.organizationId, organizationId),
            eq(recipients.envelopeId, envelopeId),
            eq(recipients.type, 'signer'),
          ),
        )
        .orderBy(asc(recipients.routingOrder), asc(recipients.createdAt)),
      this.audit.verify(organizationId, envelopeId),
    ]);
    if (!chain.valid) {
      this.logger.error(`[ALERT] audit-chain-broken envelope=${envelopeId} (verification lookup)`);
    }

    return {
      verificationCode: formatVerificationCode(row.artifact.verificationCode),
      envelopeTitle: row.title,
      organizationName: row.organizationName,
      completedAt: row.completedAt ?? row.artifact.sealedAt,
      sealedAt: row.artifact.sealedAt,
      finalHash: row.artifact.finalHash,
      documentNames: docs.map((d) => d.name),
      signers: signers.map((s) => ({ name: s.name, email: maskEmail(s.email) })), // BR-06-06
      chainIntact: chain.valid,
    };
  }
}
