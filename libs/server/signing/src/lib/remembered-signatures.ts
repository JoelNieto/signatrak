import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  rememberedSignatures,
  type AdoptedSignatureRow,
  type Database,
  type DatabaseExecutor,
  type SavedSignatures,
} from '@signatrak/server/db';
import { DATABASE, rememberedSignatureKey, StorageService } from '@signatrak/server/core';
import { isSameName, normalizeEmail, type SignatureKind } from '@signatrak/shared/domain';
import type { VerifiedSigner } from './signer-access';

/**
 * Signatures remembered for signers without an account, by email. Extends
 * FR-04-033, which covers members only. The record is the person's, not an
 * organization's: no organization can read it or learn that it exists, and it
 * is reached only from a session that proved the mailbox (`mayUse`).
 */
@Injectable()
export class RememberedSignatures {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
  ) {}

  /**
   * Only a code sent by email proves the mailbox. With SMS the sender chose both
   * the email and the phone, so they could pair someone else's email with their
   * own phone and be shown that person's signature.
   */
  mayUse(signer: VerifiedSigner): boolean {
    return this.emailOf(signer) !== null;
  }

  private emailOf({ session, recipient }: VerifiedSigner): string | null {
    return session.method === 'code' && session.channel === 'email'
      ? normalizeEmail(recipient.email)
      : null;
  }

  async of(exec: DatabaseExecutor, signer: VerifiedSigner): Promise<SavedSignatures> {
    const email = this.emailOf(signer);
    if (!email) return {};
    const rows = await exec
      .select()
      .from(rememberedSignatures)
      .where(eq(rememberedSignatures.email, email));
    // Another name on the same email is another person, or a new name: they start over.
    const theirs = rows.filter((r) => isSameName(r.signerName, signer.recipient.name));
    return Object.fromEntries(theirs.map((r) => [r.kind, r]));
  }

  /** Remembers a copy of what was just adopted, in place of the one before. */
  async remember(
    signer: VerifiedSigner,
    adopted: Pick<AdoptedSignatureRow, 'kind' | 'method' | 'font' | 'typedText'>,
    png: Uint8Array,
  ): Promise<void> {
    const email = this.emailOf(signer);
    if (!email) return;
    const { kind, method, font, typedText } = adopted;
    const storageKey = rememberedSignatureKey(randomUUID());
    await this.storage.putObject(storageKey, png, 'image/png');
    let previous: { storageKey: string } | undefined;
    try {
      previous = await this.db.transaction(async (tx) => {
        const [previous] = await tx
          .select({ storageKey: rememberedSignatures.storageKey })
          .from(rememberedSignatures)
          .where(this.key(email, kind))
          .for('update');
        const values = { signerName: signer.recipient.name, method, font, typedText, storageKey };
        await tx
          .insert(rememberedSignatures)
          .values({ email, kind, ...values })
          .onConflictDoUpdate({
            target: [rememberedSignatures.email, rememberedSignatures.kind],
            set: { ...values, updatedAt: new Date() },
          });
        return previous;
      });
    } catch (error) {
      await this.storage.deleteObjects([storageKey]).catch(() => undefined);
      throw error;
    }
    if (previous) await this.storage.deleteObjects([previous.storageKey]).catch(() => undefined);
  }

  /** Envelopes already signed keep their own copy (BR-04-08). */
  async forget(signer: VerifiedSigner, kind: SignatureKind): Promise<void> {
    const email = this.emailOf(signer);
    if (!email) return;
    const deleted = await this.db
      .delete(rememberedSignatures)
      .where(this.key(email, kind))
      .returning({ storageKey: rememberedSignatures.storageKey });
    await this.storage.deleteObjects(deleted.map((d) => d.storageKey)).catch(() => undefined);
  }

  private key(email: string, kind: SignatureKind) {
    return and(eq(rememberedSignatures.email, email), eq(rememberedSignatures.kind, kind));
  }
}
