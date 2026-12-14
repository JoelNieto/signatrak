/**
 * AC-01-11: where to go after signing in. Only paths inside the app, so a
 * crafted link can't send the member to another site.
 */
export function safeReturnUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
  if (value.startsWith('/\\')) return '/';
  return value;
}
