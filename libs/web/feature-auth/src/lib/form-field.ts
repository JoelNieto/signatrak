/** Reads one named field of a submitted form as trimmed text. */
export function fieldOf(form: HTMLFormElement, name: string, trim = true): string {
  const raw = String(new FormData(form).get(name) ?? '');
  return trim ? raw.trim() : raw;
}

export const looksLikeEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** BR-01-01, client side: 12 to 128 characters; the server checks the rest. */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
