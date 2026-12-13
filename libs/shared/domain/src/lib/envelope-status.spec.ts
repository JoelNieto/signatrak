import { describe, expect, it } from 'vitest';
import { deriveEnvelopeStatus } from './envelope-status';

const signer = (status: 'pending' | 'sent' | 'viewed' | 'signed' | 'declined') =>
  ({ type: 'signer', status }) as const;
const cc = { type: 'cc', status: 'pending' } as const;

describe('deriveEnvelopeStatus', () => {
  it('keeps draft and manually set terminal states', () => {
    expect(deriveEnvelopeStatus('draft', [signer('signed')])).toBe('draft');
    expect(deriveEnvelopeStatus('voided', [signer('signed')])).toBe('voided');
    expect(deriveEnvelopeStatus('expired', [signer('viewed')])).toBe('expired');
  });

  it('is sent while no signer has opened it', () => {
    expect(deriveEnvelopeStatus('sent', [signer('sent'), signer('pending'), cc])).toBe('sent');
  });

  it('is viewed once any signer viewed or signed', () => {
    expect(deriveEnvelopeStatus('sent', [signer('viewed'), signer('sent')])).toBe('viewed');
    expect(deriveEnvelopeStatus('sent', [signer('signed'), signer('pending')])).toBe('viewed');
  });

  it('is completed only when every signer signed, ignoring CC', () => {
    expect(deriveEnvelopeStatus('viewed', [signer('signed'), signer('signed'), cc])).toBe(
      'completed',
    );
  });

  it('is declined as soon as one signer declines', () => {
    expect(deriveEnvelopeStatus('viewed', [signer('signed'), signer('declined')])).toBe('declined');
  });
});
