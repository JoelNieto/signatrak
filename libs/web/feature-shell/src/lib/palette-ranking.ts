/** What the command palette ranks: a name, plus words it should also answer to. */
export interface Rankable {
  label: string;
  keywords?: readonly string[];
}

/** Lower case, accents dropped: "Configuración" matches "configuracion". */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('es-PA')
    .trim();
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const c of haystack) if (c === needle[i]) i++;
  return i === needle.length;
}

/** How well one query word fits an entry; 0 means it does not. */
function scoreToken(token: string, label: string, keywords: readonly string[]): number {
  if (label.startsWith(token)) return 100;
  if (label.split(/\s+/).some((w) => w.startsWith(token))) return 80;
  if (label.includes(token)) return 60;
  if (keywords.some((k) => k.startsWith(token))) return 50;
  if (keywords.some((k) => k.includes(token))) return 40;
  if (token.length > 1 && isSubsequence(token, label.replace(/\s+/g, ''))) return 10;
  return 0;
}

/**
 * Filters and orders palette entries for a query. Every word of the query
 * must match the name or a keyword; better matches (start of the name, start
 * of a word, inside it, a keyword, letters in order) come first, and ties
 * keep the given order. An empty query keeps every entry as given.
 */
export function rankEntries<T extends Rankable>(query: string, entries: readonly T[]): T[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...entries];
  return entries
    .map((entry, index) => {
      const label = normalize(entry.label);
      const keywords = (entry.keywords ?? []).map(normalize);
      let score = 0;
      for (const token of tokens) {
        const s = scoreToken(token, label, keywords);
        if (s === 0) return null;
        score += s;
      }
      return { entry, index, score };
    })
    .filter((r): r is { entry: T; index: number; score: number } => r !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((r) => r.entry);
}
