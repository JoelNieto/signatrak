import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GUIDES } from './guides';
import { renderGuide, slugify } from './markdown';

/*
 * The docs test (FRD-08 "Developer guides"): every request in a guide's code
 * samples must exist in the public OpenAPI document, with the method it uses
 * and only body fields the endpoint accepts. A public API change that breaks a
 * sample fails the build until the guide is updated.
 */

const ROOT = join(__dirname, '../../../../..');
const GUIDES_DIR = join(__dirname, '../guides');

interface Schema {
  $ref?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
}
interface Operation {
  requestBody?: { content?: Record<string, { schema?: Schema }> };
}
const openApi = JSON.parse(
  readFileSync(join(ROOT, 'apps/api-rest/openapi.public.json'), 'utf8'),
) as {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
};

const resolve = (schema: Schema | undefined): Schema | undefined =>
  schema?.$ref ? openApi.components.schemas[schema.$ref.split('/').pop() ?? ''] : schema;

interface Sample {
  guide: string;
  method: string;
  path: string;
  body?: Record<string, unknown>;
}

function codeBlocks(markdown: string): { lang: string; code: string }[] {
  return [...markdown.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map((m) => ({
    lang: m[1],
    code: m[2],
  }));
}

/** `$VAR` and `${expr}` path segments become a placeholder id. */
const normalizePath = (path: string) =>
  path
    .split('?')[0]
    .replace(/\$\{[^}]+\}/g, 'ID')
    .replace(/\$[A-Z_]+/g, 'ID');

function samplesOf(guide: string, markdown: string): Sample[] {
  const out: Sample[] = [];
  for (const { lang, code } of codeBlocks(markdown)) {
    if (lang === 'sh') {
      for (const command of code.replace(/\\\n/g, ' ').split('\n')) {
        if (!command.trim().startsWith('curl')) continue;
        const url = /\$SIGNATRAK_URL(\/v1\/[^"\s]*)/.exec(command);
        if (!url) continue;
        const method = /-X (\w+)/.exec(command)?.[1] ?? 'GET';
        const data = /-d '([\s\S]*?)'(?:\s|$)/.exec(command.replace(/'"\$[A-Z_]+"'/g, 'ID'));
        out.push({
          guide,
          method,
          path: normalizePath(url[1]),
          body: data ? (JSON.parse(data[1]) as Record<string, unknown>) : undefined,
        });
      }
    } else if (lang === 'js') {
      for (const m of code.matchAll(/api\(\s*'(\w+)',\s*[`'](\/v1\/[^`']*)[`']/g)) {
        out.push({ guide, method: m[1], path: normalizePath(m[2]) });
      }
    }
  }
  return out;
}

function operationFor(method: string, path: string): Operation | undefined {
  for (const [template, item] of Object.entries(openApi.paths)) {
    const pattern = new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`);
    if (pattern.test(path)) {
      const op = item[method.toLowerCase()];
      if (op) return op;
    }
  }
  return undefined;
}

/** Keys of `value` the schema does not declare, one level into arrays of objects. */
function unknownKeys(
  value: Record<string, unknown>,
  schema: Schema | undefined,
  at = '',
): string[] {
  const props = resolve(schema)?.properties ?? {};
  const out: string[] = [];
  for (const [key, v] of Object.entries(value)) {
    const prop = props[key];
    if (!prop) {
      out.push(`${at}${key}`);
      continue;
    }
    if (Array.isArray(v)) {
      for (const item of v) {
        if (item && typeof item === 'object') {
          out.push(...unknownKeys(item as Record<string, unknown>, prop.items, `${at}${key}[].`));
        }
      }
    }
  }
  return out;
}

const files = readdirSync(GUIDES_DIR).filter((f) => f.endsWith('.md'));
const markdownOf = (slug: string) => readFileSync(join(GUIDES_DIR, `${slug}.md`), 'utf8');

describe('developer guides (FR-08-069..073)', () => {
  it('FR-08-073: every guide in the navigation has a Markdown file, and the reverse', () => {
    expect(files.map((f) => f.replace(/\.md$/, '')).sort()).toEqual(
      GUIDES.map((g) => g.slug).sort(),
    );
  });

  const samples = GUIDES.flatMap((g) => samplesOf(g.slug, markdownOf(g.slug)));

  it('FR-08-069: Primeros pasos covers the whole flow', () => {
    const calls = samples
      .filter((s) => s.guide === 'primeros-pasos')
      .map((s) => `${s.method} ${s.path}`);
    expect(calls).toEqual(
      expect.arrayContaining([
        'GET /v1/me',
        'GET /v1/templates',
        'GET /v1/templates/ID',
        'POST /v1/envelopes',
        'GET /v1/envelopes/ID',
        'GET /v1/envelopes/ID/download',
      ]),
    );
  });

  it('FR-08-070: Webhooks covers subscribing, testing, deliveries, replay and rotation', () => {
    const calls = samples.filter((s) => s.guide === 'webhooks').map((s) => `${s.method} ${s.path}`);
    expect(calls).toEqual(
      expect.arrayContaining([
        'POST /v1/webhooks',
        'POST /v1/webhooks/ID/test',
        'GET /v1/webhooks/ID/deliveries',
        'POST /v1/webhooks/ID/deliveries/ID/replay',
        'POST /v1/webhooks/ID/rotate-secret',
      ]),
    );
    const text = markdownOf('webhooks');
    expect(text).toContain('webhook-id');
    expect(text).toContain('from standardwebhooks.webhooks import Webhook');
    expect(text).toContain("import { Webhook } from 'standardwebhooks'");
  });

  it.each(samples.map((s) => [`${s.guide}: ${s.method} ${s.path}`, s] as const))(
    'the sample %s matches the OpenAPI document',
    (_name, sample) => {
      const op = operationFor(sample.method, sample.path);
      expect(op, `${sample.method} ${sample.path} is not a public endpoint`).toBeDefined();
      if (sample.body) {
        const schema = op?.requestBody?.content?.['application/json']?.schema;
        expect(unknownKeys(sample.body, schema)).toEqual([]);
      }
    },
  );

  it('links between guides point to a guide, one of its headings, or the reference', () => {
    const anchors = new Map(
      GUIDES.map((g) => [
        g.slug,
        new Set(renderGuide(markdownOf(g.slug)).sections.map((s) => s.id)),
      ]),
    );
    for (const g of GUIDES) {
      for (const [, target] of markdownOf(g.slug).matchAll(/\]\((\/docs\/[^)]*)\)/g)) {
        const [path, hash] = target.split('#');
        const slug = path.replace('/docs/', '');
        if (slug === 'api') continue;
        expect(anchors.has(slug), `${g.slug} links to ${target}`).toBe(true);
        if (hash) expect(anchors.get(slug)?.has(hash), `${g.slug} links to ${target}`).toBe(true);
      }
    }
  });
});

describe('renderGuide', () => {
  it('gives headings anchors and lists the level-2 ones', () => {
    const { html, sections } = renderGuide('# Guía\n\n## Reintentos seguros\n\nTexto');
    expect(html).toContain('<h2 id="reintentos-seguros">Reintentos seguros</h2>');
    expect(sections).toEqual([{ id: 'reintentos-seguros', text: 'Reintentos seguros' }]);
    expect(slugify('Límites y paginación')).toBe('limites-y-paginacion');
  });
});
