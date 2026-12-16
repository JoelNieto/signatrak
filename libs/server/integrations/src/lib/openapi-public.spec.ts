import { describe, expect, it } from 'vitest';
import { publicOpenApi, type OpenApiDocument } from './openapi-public';

const doc: OpenApiDocument = {
  openapi: '3.0.0',
  info: { title: 'API' },
  tags: [{ name: 'Sobres' }, { name: 'signing' }],
  paths: {
    '/v1/envelopes': {
      get: {
        tags: ['Sobres'],
        security: [{ apiKey: [] }],
        responses: {
          200: {
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/EnvelopeListDto' } },
            },
          },
        },
      },
    },
    '/v1/envelopes/{id}/download': {
      get: { tags: ['Sobres'], security: [{ apiKey: [] }, { session: [] }] },
    },
    '/v1/signing/{token}': { get: { tags: ['signing'], responses: {} } },
    '/v1/uploads': { post: { tags: ['uploads'], security: [{ session: [] }] } },
  },
  components: {
    schemas: {
      EnvelopeListDto: {
        properties: { data: { items: { $ref: '#/components/schemas/EnvelopeDto' } } },
      },
      EnvelopeDto: { properties: { id: { type: 'string' } } },
      SignerEnvelopeDto: { properties: {} },
    },
    securitySchemes: { apiKey: { type: 'http' }, session: { type: 'apiKey' } },
  },
};

describe('publicOpenApi (FR-08-067)', () => {
  it('AC-08-12: keeps API-key routes only, with the schemas and tags they use', () => {
    const out = publicOpenApi(doc);
    expect(Object.keys(out.paths)).toEqual(['/v1/envelopes', '/v1/envelopes/{id}/download']);
    expect(out.paths['/v1/envelopes/{id}/download']['get']).toMatchObject({
      security: [{ apiKey: [] }],
    });
    expect(Object.keys(out.components?.schemas ?? {}).sort()).toEqual([
      'EnvelopeDto',
      'EnvelopeListDto',
    ]);
    expect(out.tags).toEqual([{ name: 'Sobres' }]);
    expect(Object.keys(out.components?.securitySchemes ?? {})).toEqual(['apiKey']);
  });

  it('keeps extra schemas asked for by name, such as the webhook body', () => {
    const out = publicOpenApi(doc, { schemas: ['SignerEnvelopeDto'] });
    expect(Object.keys(out.components?.schemas ?? {})).toContain('SignerEnvelopeDto');
  });
});
