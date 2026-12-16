import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The committed reference (`pnpm codegen` regenerates it). */
const publicDoc = JSON.parse(
  readFileSync(join(__dirname, '../../../../../apps/api-rest/openapi.public.json'), 'utf8'),
) as { paths: Record<string, Record<string, unknown>> };

describe('apps/api-rest/openapi.public.json', () => {
  it('AC-08-12: lists the FRD-08 routes and none of the signer, session or app-only routes', () => {
    const paths = Object.keys(publicDoc.paths);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/v1/me',
        '/v1/templates',
        '/v1/templates/{id}',
        '/v1/envelopes',
        '/v1/envelopes/{id}',
        '/v1/envelopes/{id}/send',
        '/v1/envelopes/{id}/download',
      ]),
    );
    for (const path of paths) {
      expect(path).not.toMatch(/\/(signing|session|uploads|invitations|organization|verify)\b/);
    }
  });
});
