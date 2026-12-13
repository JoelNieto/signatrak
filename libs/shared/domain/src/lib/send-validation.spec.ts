import { describe, expect, it } from 'vitest';
import { validateForSend } from './send-validation';
import type { DraftForSend } from './send-validation';

const base = (): DraftForSend => ({
  documents: [{ id: 'd1' }],
  recipients: [
    { id: 'a', name: 'Ana', email: 'ana@ejemplo.com', type: 'signer' },
    { id: 'b', name: 'Beto', email: 'beto@ejemplo.com', type: 'signer' },
    { id: 'c', name: 'Carla', email: 'carla@ejemplo.com', type: 'cc' },
  ],
  fields: [
    { recipientId: 'a', type: 'signature' },
    { recipientId: 'b', type: 'signature' },
  ],
  expiryDays: 30,
});

describe('validateForSend', () => {
  it('accepts a valid draft', () => {
    expect(validateForSend(base())).toEqual([]);
  });

  it('AC-03-03: blocks a signer with no Firma field', () => {
    const draft = {
      ...base(),
      fields: [
        { recipientId: 'a', type: 'signature' as const },
        { recipientId: 'b', type: 'initials' as const },
      ],
    };
    expect(validateForSend(draft)).toEqual([
      { code: 'missingSignature', recipientId: 'b', nombre: 'Beto' },
    ]);
  });

  it('BR-03-03: needs a document and a signer', () => {
    const codes = validateForSend({ ...base(), documents: [], recipients: [], fields: [] }).map(
      (i) => i.code,
    );
    expect(codes).toEqual(['noDocuments', 'noSigners']);
  });

  it('BR-03-05: rejects the same email twice as signer, case-insensitively', () => {
    const draft = base();
    const recipients = [
      ...draft.recipients,
      { id: 'd', name: 'Ana 2', email: 'ANA@ejemplo.com', type: 'signer' as const },
    ];
    const fields = [...draft.fields, { recipientId: 'd', type: 'signature' as const }];
    expect(validateForSend({ ...draft, recipients, fields })).toEqual([
      { code: 'duplicateSigner', recipientId: 'd', email: 'ana@ejemplo.com' },
    ]);
  });

  it('allows the same person as signer and CC', () => {
    const draft = base();
    const recipients = [
      ...draft.recipients,
      { id: 'e', name: 'Ana', email: 'ana@ejemplo.com', type: 'cc' as const },
    ];
    expect(validateForSend({ ...draft, recipients })).toEqual([]);
  });

  it('checks expiry range and message length', () => {
    const codes = validateForSend({ ...base(), expiryDays: 200, message: 'x'.repeat(1001) }).map(
      (i) => i.code,
    );
    expect(codes).toEqual(['invalidExpiry', 'messageTooLong']);
  });
});
