import { randomUUID } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  DATABASE,
  RuleViolation,
  savedSignatureKey,
  StorageService,
  type Actor,
} from '@signatrak/server/core';
import {
  users,
  type Database,
  type SavedSignature,
  type SavedSignatures,
} from '@signatrak/server/db';
import { signatureImageToPng } from '@signatrak/server/pdf';
import {
  checkSignatureInput,
  type SignatureInput,
  type SignatureKind,
  type SignatureMethod,
} from '@signatrak/shared/domain';

export interface SavedSignatureView {
  method: SignatureMethod;
  /** Short-lived URL of the PNG (XR-06). */
  imageUrl: string;
}

export interface SavedSignaturesView {
  signature: SavedSignatureView | null;
  initials: SavedSignatureView | null;
}

/**
 * FR-01-051: one signature and one set of initials per member, for signing from
 * the app (FR-04-033). They are the person's, so they follow them across
 * organizations, and every method only touches the actor's own row.
 */
@Injectable()
export class SavedSignatureService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly storage: StorageService,
  ) {}

  async list(actor: Actor): Promise<SavedSignaturesView> {
    const [user] = await this.db
      .select({ saved: users.savedSignature })
      .from(users)
      .where(eq(users.id, memberId(actor)));
    if (!user) throw new NotFoundException();
    return this.view(user.saved);
  }

  /** Saves or replaces one of the two. Envelopes already signed keep their own copy. */
  async save(
    actor: Actor,
    kind: SignatureKind,
    input: SignatureInput,
  ): Promise<SavedSignaturesView> {
    const userId = memberId(actor);
    const check = checkSignatureInput(input);
    if (check.issue) throw new RuleViolation(check.issue, check.params);
    let png: Buffer;
    try {
      png = await signatureImageToPng(input.image);
    } catch {
      throw new RuleViolation('signatureInvalidType');
    }
    const storageKey = savedSignatureKey(userId, randomUUID());
    await this.storage.putObject(storageKey, png, 'image/png');
    try {
      return await this.replace(userId, kind, {
        method: input.method,
        font: check.font,
        typedText: check.typedText,
        storageKey,
      });
    } catch (error) {
      await this.storage.deleteObjects([storageKey]).catch(() => undefined);
      throw error;
    }
  }

  async remove(actor: Actor, kind: SignatureKind): Promise<SavedSignaturesView> {
    return this.replace(memberId(actor), kind, undefined);
  }

  private async replace(
    userId: string,
    kind: SignatureKind,
    next: SavedSignature | undefined,
  ): Promise<SavedSignaturesView> {
    const { saved, previous } = await this.db.transaction(async (tx) => {
      // Locked: saving the signature and the initials at once must not lose one.
      const [user] = await tx
        .select({ saved: users.savedSignature })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');
      if (!user) throw new NotFoundException();
      const saved: SavedSignatures = { ...user.saved, [kind]: next };
      await tx
        .update(users)
        .set({ savedSignature: saved, updatedAt: new Date() })
        .where(eq(users.id, userId));
      return { saved, previous: user.saved?.[kind] };
    });
    // After the commit; a leftover file is unreachable, so a failure here is not the member's.
    if (previous) {
      await this.storage.deleteObjects([previous.storageKey]).catch(() => undefined);
    }
    return this.view(saved);
  }

  private async view(saved: SavedSignatures | null): Promise<SavedSignaturesView> {
    const one = async (s: SavedSignature | undefined) =>
      s ? { method: s.method, imageUrl: await this.storage.presignDownload(s.storageKey) } : null;
    return { signature: await one(saved?.signature), initials: await one(saved?.initials) };
  }
}

/** API clients (FRD-08) have no person behind them. */
function memberId(actor: Actor): string {
  if (actor.kind !== 'member') throw new NotFoundException();
  return actor.userId;
}
