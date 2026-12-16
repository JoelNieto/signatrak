import { describe, expect, it } from 'vitest';
import { loadServerEnv, smsAvailable } from './config';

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

  it('FRD-01: production needs its own auth secret and a Resend key', () => {
    expect(() =>
      loadServerEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://u:p@localhost:5432/db',
        SIGNING_TOKEN_SECRET: 'x'.repeat(40),
        SEAL_CERTIFICATE_PEM: 'pem',
        SEAL_PRIVATE_KEY_PEM: 'pem',
      }),
    ).toThrow(/BETTER_AUTH_SECRET[\s\S]*RESEND_API_KEY/);
  });
});

describe('FRD-07 configuration', () => {
  const production = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    SIGNING_TOKEN_SECRET: 'x'.repeat(40),
    BETTER_AUTH_SECRET: 'y'.repeat(40),
    RESEND_API_KEY: 're_test',
    RESEND_WEBHOOK_SECRET: 'whsec_dGVzdA==',
    API_KEY_PEPPER: 'p'.repeat(40),
    WEBHOOK_SECRETS_KEY: Buffer.alloc(32, 7).toString('base64'),
    SEAL_CERTIFICATE_PEM: 'pem',
    SEAL_PRIVATE_KEY_PEM: 'pem',
  };

  it('BR-07-01: production needs its own notifications key', () => {
    expect(() => loadServerEnv(production)).toThrow(/NOTIFICATIONS_KEY/);
    const key = Buffer.alloc(32, 7).toString('base64');
    expect(loadServerEnv({ ...production, NOTIFICATIONS_KEY: key }).NOTIFICATIONS_KEY).toBe(key);
  });

  it('BR-07-01: the key must be 32 bytes', () => {
    expect(() =>
      loadServerEnv({ ...production, NOTIFICATIONS_KEY: Buffer.alloc(16).toString('base64') }),
    ).toThrow(/32 bytes/);
  });
});

describe('FRD-07 webhook secret', () => {
  it('FR-07-020: production needs the Resend webhook secret', () => {
    expect(() =>
      loadServerEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://u:p@localhost:5432/db',
        SIGNING_TOKEN_SECRET: 'x'.repeat(40),
        BETTER_AUTH_SECRET: 'y'.repeat(40),
        RESEND_API_KEY: 're_test',
        NOTIFICATIONS_KEY: Buffer.alloc(32, 7).toString('base64'),
        SEAL_CERTIFICATE_PEM: 'pem',
        SEAL_PRIVATE_KEY_PEM: 'pem',
      }),
    ).toThrow(/RESEND_WEBHOOK_SECRET/);
  });

  it('FR-07-041: Twilio settings go together and turn SMS on', () => {
    const base = { DATABASE_URL: 'postgres://u:p@localhost:5432/db' };
    expect(smsAvailable(loadServerEnv(base))).toBe(false);
    expect(() => loadServerEnv({ ...base, TWILIO_ACCOUNT_SID: 'AC123' })).toThrow(
      /TWILIO_ACCOUNT_SID/,
    );
    const env = loadServerEnv({
      ...base,
      TWILIO_ACCOUNT_SID: 'AC123',
      TWILIO_AUTH_TOKEN: 'token',
      TWILIO_FROM: '+15005550006',
    });
    expect(smsAvailable(env)).toBe(true);
  });
});

describe('FRD-08 configuration', () => {
  it('FR-08-002: production needs its own API key pepper', () => {
    const production = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://u:p@localhost:5432/db',
      SIGNING_TOKEN_SECRET: 'x'.repeat(40),
      BETTER_AUTH_SECRET: 'y'.repeat(40),
      RESEND_API_KEY: 're_test',
      RESEND_WEBHOOK_SECRET: 'whsec_dGVzdA==',
      NOTIFICATIONS_KEY: Buffer.alloc(32, 7).toString('base64'),
      WEBHOOK_SECRETS_KEY: Buffer.alloc(32, 9).toString('base64'),
      SEAL_CERTIFICATE_PEM: 'pem',
      SEAL_PRIVATE_KEY_PEM: 'pem',
    };
    expect(() => loadServerEnv(production)).toThrow(/API_KEY_PEPPER/);
    const pepper = 'p'.repeat(40);
    expect(loadServerEnv({ ...production, API_KEY_PEPPER: pepper }).API_KEY_PEPPER).toBe(pepper);
  });

  it('FR-08-041: the development webhook secrets key is a valid AES-256 key', () => {
    const key = loadServerEnv({
      DATABASE_URL: 'postgres://u:p@localhost:5432/db',
    }).WEBHOOK_SECRETS_KEY;
    expect(Buffer.from(key, 'base64')).toHaveLength(32);
  });

  it('FR-08-041: production needs its own webhook secrets key', () => {
    const production = {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://u:p@localhost:5432/db',
      SIGNING_TOKEN_SECRET: 'x'.repeat(40),
      BETTER_AUTH_SECRET: 'y'.repeat(40),
      RESEND_API_KEY: 're_test',
      RESEND_WEBHOOK_SECRET: 'whsec_dGVzdA==',
      NOTIFICATIONS_KEY: Buffer.alloc(32, 7).toString('base64'),
      API_KEY_PEPPER: 'p'.repeat(40),
      SEAL_CERTIFICATE_PEM: 'pem',
      SEAL_PRIVATE_KEY_PEM: 'pem',
    };
    expect(() => loadServerEnv(production)).toThrow(/WEBHOOK_SECRETS_KEY/);
  });
});
