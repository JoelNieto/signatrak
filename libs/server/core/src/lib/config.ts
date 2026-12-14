import { z } from 'zod';

const DEV_SIGNING_SECRET = 'development-only-signing-secret-do-not-use';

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
    /** Where the certificate's QR code and link point (FR-06-033); defaults to WEB_ORIGIN/verificar. */
    VERIFY_URL: z.string().url().optional(),
  })
  .refine(
    (env) => env.NODE_ENV !== 'production' || env.SIGNING_TOKEN_SECRET !== DEV_SIGNING_SECRET,
    {
      path: ['SIGNING_TOKEN_SECRET'],
      message: 'must be set in production',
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

export function loadServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const parsed = serverEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
