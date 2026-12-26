import { inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, type ActivatedRouteSnapshot, type ViewTransitionInfo } from '@angular/router';

/** The page an address shows: the path segments of every level, without query or fragment. */
export function pageKey(snapshot: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let r: ActivatedRouteSnapshot | null = snapshot; r; r = r.firstChild) {
    parts.push(r.url.map((u) => u.path).join('/'));
  }
  return parts.filter(Boolean).join('/');
}

/**
 * Router view transitions (navigation audit, motion): marks Back so the page
 * settles from above (motion.css). The cross-fade is for going to another
 * page; when only the query or fragment changes (the Sobres view tabs, the
 * editor's ?paso=, Mi perfil anchors) the page updates in place, and any
 * motion is the page's own (e.g. the step slide).
 */
export function onShellViewTransition({ transition, from, to }: ViewTransitionInfo): void {
  const router = inject(Router);
  const root = inject(DOCUMENT).documentElement;
  if (pageKey(from) === pageKey(to)) {
    transition.skipTransition();
    return;
  }
  root.dataset['navDirection'] =
    router.getCurrentNavigation()?.trigger === 'popstate' ? 'back' : 'forward';
  void transition.finished.finally(() => delete root.dataset['navDirection']);
}
