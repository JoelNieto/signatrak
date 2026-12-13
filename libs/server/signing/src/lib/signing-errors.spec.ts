import { describe, expect, it } from 'vitest';
import { SignerSessionRequired, SigningLinkUnavailable } from './signing-errors';

describe('signing errors (FR-04-003, FR-04-011)', () => {
  it('unknown links are 404, links that stopped working are 410 with link.<problem>', () => {
    expect(new SigningLinkUnavailable('invalid').getStatus()).toBe(404);
    const voided = new SigningLinkUnavailable('voided', { motivo: 'x' });
    expect(voided.getStatus()).toBe(410);
    expect(voided.getResponse()).toMatchObject({ reason: 'link.voided', params: { motivo: 'x' } });
  });

  it('a missing or ended session is 401 sessionRequired', () => {
    const err = new SignerSessionRequired();
    expect(err.getStatus()).toBe(401);
    expect(err.getResponse()).toMatchObject({ reason: 'sessionRequired' });
  });
});
