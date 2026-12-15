import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

/** full: sidebar (1280 px and up); rail: icon strip (768 to 1279 px); phone: bottom tabs. */
export type ShellMode = 'full' | 'rail' | 'phone';

const COLLAPSED_KEY = 'st-sidebar-collapsed';

export function shellModeFor(width: number): ShellMode {
  if (width >= 1280) return 'full';
  if (width >= 768) return 'rail';
  return 'phone';
}

/** Breakpoint and the member's collapse choice, which is kept per browser. */
@Injectable({ providedIn: 'root' })
export class ShellLayout {
  private readonly window = inject(DOCUMENT).defaultView;
  readonly mode = signal<ShellMode>(shellModeFor(this.window?.innerWidth ?? 1440));
  readonly collapsed = signal(this.read());

  constructor() {
    const win = this.window;
    if (!win?.matchMedia) return;
    const queries = [win.matchMedia('(min-width: 1280px)'), win.matchMedia('(min-width: 768px)')];
    const update = () => this.mode.set(shellModeFor(win.innerWidth));
    queries.forEach((q) => q.addEventListener('change', update));
    inject(DestroyRef).onDestroy(() =>
      queries.forEach((q) => q.removeEventListener('change', update)),
    );
  }

  toggleCollapsed(): void {
    const next = !this.collapsed();
    this.collapsed.set(next);
    try {
      this.window?.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // Storage can be off (private mode); the choice then lasts for this visit.
    }
  }

  private read(): boolean {
    try {
      return this.window?.localStorage.getItem(COLLAPSED_KEY) === '1';
    } catch {
      return false;
    }
  }
}
