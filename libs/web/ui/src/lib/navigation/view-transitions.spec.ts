import type { ActivatedRouteSnapshot } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { pageKey } from './view-transitions';

/** A snapshot chain: one level per path, each with its URL segments, sharing the query. */
function snapshot(levels: string[], queryParams: Record<string, string> = {}) {
  let child: ActivatedRouteSnapshot | null = null;
  for (const level of [...levels].reverse()) {
    child = {
      url: level ? level.split('/').map((path) => ({ path })) : [],
      queryParams,
      fragment: null,
      firstChild: child,
    } as unknown as ActivatedRouteSnapshot;
  }
  return child as ActivatedRouteSnapshot;
}

describe('pageKey', () => {
  it('names the page by its path at every level', () => {
    expect(pageKey(snapshot(['', 'sobres/abc', 'editar']))).toBe('sobres/abc/editar');
    expect(pageKey(snapshot(['', '']))).toBe('');
  });

  it('is the same when only the query changes, so switching a view tab does not cross-fade', () => {
    expect(pageKey(snapshot(['', ''], { vista: 'borradores' }))).toBe(pageKey(snapshot(['', ''])));
    expect(pageKey(snapshot(['', 'sobres/abc', 'editar'], { paso: 'campos' }))).toBe(
      pageKey(snapshot(['', 'sobres/abc', 'editar'], { paso: 'documentos' })),
    );
    expect(pageKey(snapshot(['', 'plantillas']))).not.toBe(pageKey(snapshot(['', ''])));
  });
});
