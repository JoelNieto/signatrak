/**
 * FRD-08 "Envelope objects": the shapes the public API returns and webhooks
 * carry (FR-08-043). Every object names itself in `object`; times are UTC
 * ISO 8601 (XR-02). Signer access tokens, codes and links never appear
 * (BR-08-05).
 */

export interface PublicDocument {
  object: 'document';
  id: string;
  name: string;
  order: number;
  pageCount: number | null;
}

export interface PublicEnvelopeDocument extends PublicDocument {
  /** SHA-256 at send (FR-03-041). */
  sha256AtSend: string | null;
}

export interface PublicRecipient {
  object: 'recipient';
  id: string;
  /** The template role key, when the envelope came from a template. */
  role: string | null;
  type: string;
  name: string;
  email: string;
  phone: string | null;
  routingOrder: number;
  verificationMethod: string;
  status: string;
  sentAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  declinedAt: string | null;
  declineReason: string | null;
}

export interface PublicEnvelopeField {
  key: string;
  type: string;
  label: string | null;
  value: string | null;
}

export interface PublicEnvelope {
  object: 'envelope';
  id: string;
  livemode: boolean;
  status: string;
  title: string;
  subject: string | null;
  message: string | null;
  templateId: string | null;
  sender: { userId: string; name: string };
  settings: {
    expiresInDays: number;
    reminders: boolean;
    reminderIntervalDays: number;
    routingEnabled: boolean;
  };
  metadata: Record<string, string>;
  documents: PublicEnvelopeDocument[];
  recipients: PublicRecipient[];
  fields: PublicEnvelopeField[];
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  expiresAt: string | null;
  completedAt: string | null;
  voidedAt: string | null;
}

export interface PublicTemplateSummary {
  object: 'template';
  id: string;
  livemode: boolean;
  name: string;
  description: string | null;
  usable: boolean;
  documentCount: number;
  roles: { key: string; name: string; type: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicTemplate {
  object: 'template';
  id: string;
  livemode: boolean;
  name: string;
  description: string | null;
  usable: boolean;
  settings: {
    subject: string | null;
    message: string | null;
    expiryDays: number | null;
    reminderEnabled: boolean | null;
    reminderIntervalDays: number | null;
    routingEnabled: boolean;
  };
  documents: PublicDocument[];
  roles: {
    key: string;
    name: string;
    type: string;
    routingOrder: number;
    verificationMethod: string;
    fixedPerson: { name: string; email: string; phone: string | null } | null;
  }[];
  fields: {
    key: string;
    type: string;
    label: string | null;
    required: boolean;
    options: string[] | null;
    defaultValue: string | null;
  }[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicAuditEvent {
  object: 'audit_event';
  id: string;
  sequence: number;
  type: string;
  actor: { kind: string; id: string | null; name: string | null; email: string | null };
  ip: string | null;
  userAgent: string | null;
  payload: Record<string, unknown>;
  hash: string;
  occurredAt: string;
}
