import { z } from 'zod';

const DEV_SIGNING_SECRET = 'development-only-signing-secret-do-not-use';
const DEV_AUTH_SECRET = 'development-only-better-auth-secret-do-not-use';
/** 32 bytes, base64: encrypts queued notifications outside production only. */
const DEV_NOTIFICATIONS_KEY = Buffer.from('development-only-notifications-k').toString('base64');
const DEV_WEBHOOK_SECRETS_KEY = Buffer.from('development-only-webhook-secrets').toString('base64');
const DEV_API_KEY_PEPPER = 'development-only-api-key-pepper-do-not-use';

/** Environment shared by both API apps. Validated once at boot; invalid config fails fast. */
export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().url(),
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().default('us-east-1'),
    S3_BUCKET: z.string().default('signatrak-documents'),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    /** SeaweedFS and most local S3 emulators need path-style URLs. */
    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    /** Lifetime of presigned upload/download URLs (XR-06: short-lived). */
    PRESIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(900).default(300),
    WEB_ORIGIN: z.string().url().default('http://localhost:4200'),
    /**
     * Derives signers' link tokens (see signing-links.ts). Rotating it revokes
     * every outstanding signing link. Required in production.
     */
    SIGNING_TOKEN_SECRET: z.string().min(32).default(DEV_SIGNING_SECRET),
    /**
     * FR-06-023: the platform seal, as PEM (self-issued for now: FRD-06 Decisions;
     * create one with `pnpm seal:create-test-cert`). Outside production a
     * throwaway self-issued seal is made at boot when these are missing.
     */
    SEAL_CERTIFICATE_PEM: z.string().optional(),
    SEAL_PRIVATE_KEY_PEM: z.string().optional(),
    /**
     * FRD-08 D4: the separate seal for test envelopes, as PEM. When missing, a
     * self-issued "sello de prueba" is made at boot in every environment: test
     * envelopes never verify, so a seal that changes per restart is harmless.
     */
    SEAL_TEST_CERTIFICATE_PEM: z.string().optional(),
    SEAL_TEST_PRIVATE_KEY_PEM: z.string().optional(),
    /** Where the certificate's QR code and link point (FR-06-033); defaults to WEB_ORIGIN/verificar. */
    VERIFY_URL: z.string().url().optional(),
    /**
     * FRD-01: signs the session cookie and encrypts TOTP secrets and backup
     * codes (BR-01-09). Rotating it signs every member out. Required in production.
     */
    BETTER_AUTH_SECRET: z.string().min(32).default(DEV_AUTH_SECRET),
    /** FRD-01 Decisions: account emails go through Resend. Without a key they are logged (development only). */
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default('SignaTrak <no-reply@signatrak.app>'),
    /** FR-07-020: verifies Resend's delivery webhooks (whsec_…). Required in production. */
    RESEND_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
    /** FR-07-017: the address envelope emails come from, shown as "{Remitente} vía SignaTrak". */
    EMAIL_FROM_NOTIFICATIONS: z.string().email().default('notificaciones@signatrak.app'),
    /**
     * BR-07-01: AES-256 key, base64, for queued notifications (signing links and
     * codes). Rotating it makes queued, unsent notifications unreadable. Required in production.
     */
    NOTIFICATIONS_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64')
      .default(DEV_NOTIFICATIONS_KEY),
    /**
     * FR-07-040, FR-07-041: SMS codes through Twilio. Optional: without all
     * three, the SMS option is hidden and signers verify by email.
     */
    TWILIO_ACCOUNT_SID: z.string().startsWith('AC').optional(),
    TWILIO_AUTH_TOKEN: z.string().min(1).optional(),
    /** E.164 number or alphanumeric sender ID (open item: alphanumeric senders in Panama). */
    TWILIO_FROM: z.string().min(1).optional(),
    /** Development only: Mailpit's web address; emails land there (docker-compose). */
    MAILPIT_URL: z.string().url().optional(),
    /**
     * FR-08-002: HMAC key for API key secrets. Rotating it invalidates every
     * API key. Required in production (min 32 chars).
     */
    API_KEY_PEPPER: z.string().min(32).default(DEV_API_KEY_PEPPER),
    /**
     * FR-08-041: AES-256 key, base64, for webhook signing secrets. Rotating it
     * makes every subscription's secret unreadable. Required in production.
     */
    WEBHOOK_SECRETS_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64')
      .default(DEV_WEBHOOK_SECRETS_KEY),
    /** BR-01-01: check new passwords against Have I Been Pwned. Off only in tests without network. */
    PASSWORD_BREACH_CHECK: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
  })
  .refine(
    (env) => env.NODE_ENV !== 'production' || env.SIGNING_TOKEN_SECRET !== DEV_SIGNING_SECRET,
    {
      path: ['SIGNING_TOKEN_SECRET'],
      message: 'must be set in production',
    },
  )
  .refine((env) => env.NODE_ENV !== 'production' || env.BETTER_AUTH_SECRET !== DEV_AUTH_SECRET, {
    path: ['BETTER_AUTH_SECRET'],
    message: 'must be set in production',
  })
  .refine(
    (env) => env.NODE_ENV !== 'production' || env.NOTIFICATIONS_KEY !== DEV_NOTIFICATIONS_KEY,
    {
      path: ['NOTIFICATIONS_KEY'],
      message: 'must be set in production',
    },
  )
  .refine((env) => env.NODE_ENV !== 'production' || env.API_KEY_PEPPER !== DEV_API_KEY_PEPPER, {
    path: ['API_KEY_PEPPER'],
    message: 'must be set in production',
  })
  .refine(
    (env) => env.NODE_ENV !== 'production' || env.WEBHOOK_SECRETS_KEY !== DEV_WEBHOOK_SECRETS_KEY,
    {
      path: ['WEBHOOK_SECRETS_KEY'],
      message: 'must be set in production',
    },
  )
  .refine((env) => env.NODE_ENV !== 'production' || !!env.RESEND_WEBHOOK_SECRET, {
    path: ['RESEND_WEBHOOK_SECRET'],
    message: 'must be set in production',
  })
  .refine((env) => env.NODE_ENV !== 'production' || !!env.RESEND_API_KEY, {
    path: ['RESEND_API_KEY'],
    message: 'must be set in production',
  })
  .refine(
    (env) =>
      [env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, env.TWILIO_FROM].every((v) => !v) ||
      [env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, env.TWILIO_FROM].every((v) => !!v),
    {
      path: ['TWILIO_ACCOUNT_SID'],
      message: 'TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM go together',
    },
  )
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' || (!!env.SEAL_CERTIFICATE_PEM && !!env.SEAL_PRIVATE_KEY_PEM),
    {
      path: ['SEAL_CERTIFICATE_PEM'],
      message: 'and SEAL_PRIVATE_KEY_PEM must be set in production',
    },
  );

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** FR-07-041: SMS codes are offered only when Twilio is configured. */
export function smsAvailable(
  env: Pick<ServerEnv, 'TWILIO_ACCOUNT_SID' | 'TWILIO_AUTH_TOKEN' | 'TWILIO_FROM'>,
): boolean {
  return !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM);
}

export function loadServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const parsed = serverEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
