import { describe, expect, it } from 'vitest';
import { loadServerEnv } from './config';

describe('loadServerEnv', () => {
  it('applies defaults', () => {
    const env = loadServerEnv({ DATABASE_URL: 'postgres://u:p@localhost:5432/db' });
    expect(env.NODE_ENV).toBe('development');
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
    expect(env.PRESIGNED_URL_TTL_SECONDS).toBe(300);
  });

  it('fails fast with every invalid variable listed', () => {
    expect(() => loadServerEnv({ PRESIGNED_URL_TTL_SECONDS: '5' })).toThrow(
      /DATABASE_URL[\s\S]*PRESIGNED_URL_TTL_SECONDS/,
    );
  });
});
