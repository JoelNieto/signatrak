import { describe, expect, it } from 'vitest';
import { isKeyInOrganization, uploadKey } from './storage.service';

describe('storage keys', () => {
  it('prefixes keys with the organization (XR-03)', () => {
    const key = uploadKey('org-1', 'u-1');
    expect(key).toBe('org-1/uploads/u-1.pdf');
    expect(isKeyInOrganization(key, 'org-1')).toBe(true);
    expect(isKeyInOrganization(key, 'org-10')).toBe(false);
  });
});
