import { eq } from 'drizzle-orm';
import {
  documents,
  envelopes,
  fields,
  recipients,
  type Database,
  type DocumentRow,
  type EnvelopeRow,
  type FieldRow,
  type RecipientRow,
  type Transaction,
} from '@signatrak/server/db';
import type { Tenant } from '@signatrak/server/db/testing';
import {
  SigningLinks,
  type EnvelopeNotification,
  type Notifier,
  type RoutingTurns,
  type SealingQueue,
  type StorageService,
} from '@signatrak/server/core';
import {
  signersToNotify,
  type FieldStyle,
  type FieldType,
  type VerificationMethod,
} from '@signatrak/shared/domain';

/** Test-only helpers for the signing integration specs. */

export const links = new SigningLinks({
  SIGNING_TOKEN_SECRET: 's'.repeat(32),
  WEB_ORIGIN: 'https://app.test',
});

/** SMS is available (FR-07-041): Twilio is "configured". */
export const env = {
  SIGNING_TOKEN_SECRET: 's'.repeat(32),
  TWILIO_ACCOUNT_SID: 'ACtest',
  TWILIO_AUTH_TOKEN: 'token',
  TWILIO_FROM: '+15005550006',
};

export function recordingNotifier(): Notifier & { sent: EnvelopeNotification[] } {
  const sent: EnvelopeNotification[] = [];
  return {
    sent,
    enqueue: async (_tx: unknown, n: readonly EnvelopeNotification[]) => void sent.push(...n),
  };
}

export interface SignerSpec {
  name: string;
  order?: number;
  /** Defaults to 'sent' (turn started). */
  status?: RecipientRow['status'];
  verification?: VerificationMethod;
  phone?: string;
  email?: string;
  fields?: {
    type: FieldType;
    required?: boolean;
    page?: number;
    y?: number;
    maxLength?: number;
    options?: string[];
    style?: FieldStyle;
  }[];
}

export interface SentEnvelope {
  envelope: EnvelopeRow;
  document: DocumentRow;
  signers: RecipientRow[];
  fields: FieldRow[];
  /** Each signer's current link token, by name. */
  tokens: Record<string, string>;
}

let counter = 0;

/**
 * An envelope as it is right after send (FR-03-041): documents hashed, the
 * signers whose turn started in Enviado with a link, the rest Pendiente.
 */
export async function sentEnvelope(
  db: Database,
  tenant: Tenant,
  signers: SignerSpec[],
  opts: { routing?: boolean; expiresAt?: Date } = {},
): Promise<SentEnvelope> {
  const now = new Date();
  const [envelope] = await db
    .insert(envelopes)
    .values({
      organizationId: tenant.organizationId,
      senderId: tenant.owner.id,
      title: 'Contrato de servicios',
      message: 'Por favor firme el contrato.',
      status: 'sent',
      routingEnabled: opts.routing ?? false,
      sentAt: now,
      expiresAt: opts.expiresAt ?? new Date(now.getTime() + 30 * 86_400_000),
    })
    .returning();
  const [document] = await db
    .insert(documents)
    .values({
      organizationId: tenant.organizationId,
      envelopeId: envelope.id,
      name: 'contrato.pdf',
      order: 1,
      storageKey: `${tenant.organizationId}/documents/${envelope.id}.pdf`,
      pageCount: 2,
      pages: [
        { width: 612, height: 792 },
        { width: 612, height: 792 },
      ],
      originalHash: 'b'.repeat(64),
      contentHash: 'c'.repeat(64),
      hashAtSend: 'c'.repeat(64),
      processedAt: now,
    })
    .returning();

  const rows: RecipientRow[] = [];
  const placed: FieldRow[] = [];
  const tokens: Record<string, string> = {};
  for (const s of signers) {
    const status = s.status ?? 'sent';
    const [r] = await db
      .insert(recipients)
      .values({
        organizationId: tenant.organizationId,
        envelopeId: envelope.id,
        type: 'signer',
        name: s.name,
        email: s.email ?? `${s.name.toLowerCase()}-${Date.now()}-${counter++}@cliente.com`,
        phone: s.phone ?? null,
        verificationMethod: s.verification ?? 'email',
        routingOrder: s.order ?? 1,
        status,
        sentAt: status === 'pending' ? null : now,
      })
      .returning();
    const link = links.linkFor(r.id, r.tokenVersion);
    if (status !== 'pending') {
      await db
        .update(recipients)
        .set({ accessTokenHash: link.tokenHash })
        .where(eq(recipients.id, r.id));
    }
    tokens[s.name] = link.token;
    rows.push(r);
    for (const [i, f] of (s.fields ?? [{ type: 'signature' as FieldType }]).entries()) {
      const [field] = await db
        .insert(fields)
        .values({
          organizationId: tenant.organizationId,
          envelopeId: envelope.id,
          documentId: document.id,
          recipientId: r.id,
          type: f.type,
          page: f.page ?? 1,
          x: 50,
          y: f.y ?? 100 + i * 80,
          width: f.type === 'checkbox' ? 14 : 165,
          height: f.type === 'checkbox' ? 14 : 57,
          required: f.required ?? true,
          label: f.type === 'text' ? 'Cargo' : null,
          maxLength: f.maxLength ?? null,
          options: f.options ?? null,
          style: f.style ?? null,
        })
        .returning();
      placed.push(field);
    }
  }
  return { envelope, document, signers: rows, fields: placed, tokens };
}

/** In-memory object storage: enough for the signing specs. */
export function memoryStorage() {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    storage: {
      exists: async (key: string) => objects.has(key),
      getObject: async (key: string) => objects.get(key) ?? null,
      putObject: async (key: string, bytes: Uint8Array) => void objects.set(key, bytes),
      deleteObjects: async (keys: readonly string[]) => keys.forEach((k) => objects.delete(k)),
      presignDownload: async (key: string, name?: string) =>
        `https://s3.test/${key}${name ? `?name=${encodeURIComponent(name)}` : ''}`,
    } as unknown as StorageService,
  };
}

/**
 * Stand-in for the envelopes lib's RoutingTurns: moves the signers due now to
 * Enviado and records who was notified (FR-03-013), like the real one.
 */
export function recordingRouting(db: Database) {
  const notified: string[] = [];
  const routing = {
    async startTurn(tx: Transaction, envelope: EnvelopeRow, people: readonly RecipientRow[]) {
      const due = signersToNotify(people, envelope.routingEnabled);
      for (const r of due) {
        const link = links.linkFor(r.id, r.tokenVersion);
        await tx
          .update(recipients)
          .set({ status: 'sent', sentAt: new Date(), accessTokenHash: link.tokenHash })
          .where(eq(recipients.id, r.id));
        notified.push(r.name);
      }
      return due.length;
    },
  } as RoutingTurns;
  void db;
  return { routing, notified };
}

export function recordingSealing() {
  const queued: string[] = [];
  const sealing: SealingQueue = {
    enqueue: async ({ envelopeId }) => void queued.push(envelopeId),
  };
  return { sealing, queued };
}
