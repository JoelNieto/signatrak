import { describe, expect, it } from 'vitest';
import { accountEmailSamples } from './account-email-samples';

describe('account email samples (FR-07-016)', () => {
  it.each(accountEmailSamples('https://app.signatrak.test'))(
    '$id has a subject, HTML and text with every parameter filled in',
    (s) => {
      for (const part of [s.subject, s.html, s.text]) {
        expect(part).not.toBe('');
        expect(part).not.toMatch(/\{\w+\}|undefined/);
      }
    },
  );
});
