import { API_KEY_SECURITY } from './public-api';

/** The parts of an OpenAPI document the filter reads; everything else is copied as is. */
export interface OpenApiDocument {
  openapi: string;
  info: Record<string, unknown>;
  paths: Record<string, Record<string, unknown>>;
  tags?: { name: string; description?: string }[];
  components?: {
    schemas?: Record<string, unknown>;
    securitySchemes?: Record<string, unknown>;
  } & Record<string, unknown>;
  [key: string]: unknown;
}

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'options', 'head', 'trace'];

interface Operation {
  security?: Record<string, unknown>[];
  tags?: string[];
}

const isPublic = (op: Operation) => (op.security ?? []).some((s) => API_KEY_SECURITY in s);

function refsIn(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const v of value) refsIn(v, out);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === '$ref' && typeof v === 'string' && v.startsWith('#/components/schemas/')) {
        out.add(v.slice('#/components/schemas/'.length));
      } else {
        refsIn(v, out);
      }
    }
  }
}

/**
 * FR-08-067, AC-08-12: the document served at `/v1/openapi.json` holds only
 * the operations an API key may call, with only the schemas, tags and security
 * schemes they use. Signer, session and app-only routes are left out. An
 * operation shared with the app keeps just the API-key security. `schemas`
 * names extra schemas to keep, such as the webhook body no operation returns.
 */
export function publicOpenApi(
  doc: OpenApiDocument,
  options: { servers?: { url: string }[]; schemas?: readonly string[] } = {},
): OpenApiDocument {
  const { servers } = options;
  const paths: OpenApiDocument['paths'] = {};
  const tags = new Set<string>();
  for (const [path, item] of Object.entries(doc.paths)) {
    const kept: Record<string, unknown> = {};
    for (const [method, op] of Object.entries(item)) {
      if (!METHODS.includes(method)) continue;
      const operation = op as Operation;
      if (!isPublic(operation)) continue;
      kept[method] = { ...operation, security: [{ [API_KEY_SECURITY]: [] }] };
      for (const t of operation.tags ?? []) tags.add(t);
    }
    if (Object.keys(kept).length > 0) paths[path] = kept;
  }

  // Schemas reachable from the kept operations, following refs between schemas.
  const all = doc.components?.schemas ?? {};
  const used = new Set<string>();
  const queue = new Set<string>();
  refsIn(paths, queue);
  for (const name of options.schemas ?? []) queue.add(name);
  while (queue.size > 0) {
    const [name] = queue;
    queue.delete(name);
    if (used.has(name)) continue;
    used.add(name);
    const found = new Set<string>();
    refsIn(all[name], found);
    for (const n of found) if (!used.has(n)) queue.add(n);
  }
  const schemas = Object.fromEntries(Object.entries(all).filter(([name]) => used.has(name)));
  const scheme = doc.components?.securitySchemes?.[API_KEY_SECURITY];

  return {
    ...doc,
    ...(servers ? { servers } : {}),
    tags: (doc.tags ?? []).filter((t) => tags.has(t.name)),
    paths,
    components: {
      schemas,
      securitySchemes: scheme ? { [API_KEY_SECURITY]: scheme } : {},
    },
  };
}
