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

describe('presigned uploads (FR-03-002)', () => {
  it('carry no checksum of an empty body, so the real upload is accepted', async () => {
    const { StorageService } = await import('./storage.service');
    const storage = new StorageService({
      S3_REGION: 'us-east-1',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_FORCE_PATH_STYLE: true,
      S3_ACCESS_KEY_ID: 'k',
      S3_SECRET_ACCESS_KEY: 's',
      S3_BUCKET: 'b',
      PRESIGNED_URL_TTL_SECONDS: 300,
    } as never);
    const url = new URL(await storage.presignUpload('org-1/uploads/u-1.pdf', 'application/pdf', 5));
    expect([...url.searchParams.keys()].filter((k) => k.includes('checksum'))).toEqual([]);
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('x-amz-server-side-encryption');
  });
});
