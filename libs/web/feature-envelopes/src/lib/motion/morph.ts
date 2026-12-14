/**
 * The view-transition name that ties an envelope's title in the list to the
 * detail page's heading (navigation audit, motion: list → detail morph).
 * Ids are UUIDs, so they are valid identifiers once prefixed.
 */
export function envelopeMorphName(id: string): string {
  return `st-env-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}
