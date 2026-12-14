import { inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, type ActivatedRouteSnapshot, type ViewTransitionInfo } from '@angular/router';

/** The address without its fragment: path segments of every level, then the query. */
export function viewKey(snapshot: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let r: ActivatedRouteSnapshot | null = snapshot; r; r = r.firstChild) {
    parts.push(r.url.map((u) => u.path).join('/'));
  }
  return `${parts.filter(Boolean).join('/')}?${JSON.stringify(snapshot.queryParams)}`;
}

/**
 * Router view transitions (navigation audit, motion): marks Back so the page
 * settles from above (motion.css), and skips the animation when only the
 * fragment changes (account menu anchors on Mi perfil).
 */
export function onShellViewTransition({ transition, from, to }: ViewTransitionInfo): void {
  const router = inject(Router);
  const root = inject(DOCUMENT).documentElement;
  if (viewKey(from) === viewKey(to)) {
    transition.skipTransition();
    return;
  }
  root.dataset['navDirection'] =
    router.getCurrentNavigation()?.trigger === 'popstate' ? 'back' : 'forward';
  void transition.finished.finally(() => delete root.dataset['navDirection']);
}
