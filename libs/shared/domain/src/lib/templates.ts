import type { RecipientType } from './enums';

/* ───────────── Templates (FRD-05) ───────────── */

/**
 * FR-05-012, BR-05-08: a role's stable key, from its first name: lower case,
 * accents dropped, letters, digits and hyphens. A taken key gets "-2", "-3".
 */
export function roleKeyFor(name: string, taken: Iterable<string> = []): string {
  return keyFor(name, taken, 'rol');
}

/** BR-05-08, BR-05-10: the slug both role keys and sender field keys use. */
export function keyFor(name: string, taken: Iterable<string>, fallback: string): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || fallback;
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** BR-05-08, BR-05-10: what an API client may send as a role or sender field key. */
export function isRoleKey(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 50;
}

/**
 * FR-05-004: a template can be used once it has a document and a signer role.
 * Returns what is missing; an empty list means usable.
 */
export function templateGaps(input: {
  documentCount: number;
  roles: readonly { type: RecipientType }[];
}): ('noDocument' | 'noSignerRole')[] {
  const gaps: ('noDocument' | 'noSignerRole')[] = [];
  if (input.documentCount === 0) gaps.push('noDocument');
  if (!input.roles.some((r) => r.type === 'signer')) gaps.push('noSignerRole');
  return gaps;
}

/** FR-05-002: role names for an envelope's recipients, "Firmante 1", "Copia 1". */
export function roleNamesForRecipients(
  recipients: readonly { type: RecipientType }[],
  labels: Record<RecipientType, string> = { signer: 'Firmante', cc: 'Copia' },
): string[] {
  const seen: Record<RecipientType, number> = { signer: 0, cc: 0 };
  return recipients.map((r) => `${labels[r.type]} ${++seen[r.type]}`);
}
