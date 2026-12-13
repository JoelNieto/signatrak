import { describe, expect, it } from 'vitest';
import { canCorrectRecipient, canSenderDo } from './sender-actions';

describe('sender actions', () => {
  it('only drafts can be edited or deleted (FR-03-057, BR-03-07)', () => {
    expect(canSenderDo('draft', 'edit')).toBe(true);
    expect(canSenderDo('draft', 'delete')).toBe(true);
    expect(canSenderDo('sent', 'edit')).toBe(false);
    expect(canSenderDo('sent', 'delete')).toBe(false);
  });

  it('AC-03-07: a sent envelope offers Duplicar instead of editing', () => {
    expect(canSenderDo('viewed', 'duplicate')).toBe(true);
  });

  it('completed envelopes cannot be voided', () => {
    expect(canSenderDo('completed', 'void')).toBe(false);
    expect(canSenderDo('sent', 'void')).toBe(true);
  });

  it('AC-03-09: a signed recipient cannot be corrected', () => {
    expect(canCorrectRecipient('signed')).toBe(false);
    expect(canCorrectRecipient('viewed')).toBe(true);
  });
});
