import { effect, inject, Injectable, signal, untracked, type Signal } from '@angular/core';
import { SessionState } from './session-state';
import { DOCUMENT } from '@angular/common';

export interface RecentEnvelope {
  id: string;
  title: string;
  /** Drafts open in the editor, the rest on their detail page. */
  draft: boolean;
}

const KEY = 'st-recent-envelopes';
const MAX = 5;

/**
 * The last envelopes this browser opened, for the command palette's empty
 * state. Kept per organization so a switch never shows another tenant's
 * titles (XR-03).
 */
@Injectable({ providedIn: 'root' })
export class RecentEnvelopes {
  private readonly storage = inject(DOCUMENT).defaultView?.localStorage ?? null;
  private readonly all = signal<Record<string, RecentEnvelope[]>>(this.read());

  list(organizationId: string): RecentEnvelope[] {
    return this.all()[organizationId] ?? [];
  }

  remember(organizationId: string, envelope: RecentEnvelope): void {
    const current = this.list(organizationId).filter((e) => e.id !== envelope.id);
    const next = { ...this.all(), [organizationId]: [envelope, ...current].slice(0, MAX) };
    this.all.set(next);
    try {
      this.storage?.setItem(KEY, JSON.stringify(next));
    } catch {
      // Storage can be full or off; the list then lasts for this visit.
    }
  }

  private read(): Record<string, RecentEnvelope[]> {
    try {
      const parsed = JSON.parse(this.storage?.getItem(KEY) ?? '{}') as unknown;
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, RecentEnvelope[]>)
        : {};
    } catch {
      return {};
    }
  }
}

/**
 * Call in a page's field initializer: each envelope the page shows joins
 * the recent list once it has loaded.
 */
export function trackRecentEnvelope(
  envelope: Signal<{ id: string; title: string; status: string } | null | undefined>,
): void {
  const recent = inject(RecentEnvelopes);
  const session = inject(SessionState);
  effect(() => {
    const e = envelope();
    const organizationId = session.member()?.activeOrganizationId;
    if (!e || !organizationId || !e.title) return;
    untracked(() =>
      recent.remember(organizationId, { id: e.id, title: e.title, draft: e.status === 'draft' }),
    );
  });
}
