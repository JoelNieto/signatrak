import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { IconComponent, TranslatePipe, type IconName } from '@signatrak/web/ui';
import type { MessageKey } from '@signatrak/shared/i18n';
import { AccountMenu } from './account-menu';
import { NavList } from './nav-list';
import { NotificationBell } from './notification-bell';
import { OrgMenu } from './org-menu';
import { PaletteButton } from './palette-button';

/** Below 768 px: a top bar with the organization, the bell and the account. */
@Component({
  selector: 'st-phone-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AccountMenu, NotificationBell, OrgMenu, PaletteButton, RouterLink],
  host: {
    class:
      'sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-line bg-surface-raised px-2',
    style: 'view-transition-name: st-phone-bar',
  },
  template: `
    <!-- Final artwork only (design system: never retype the wordmark). -->
    <a routerLink="/" class="grid size-10 shrink-0 place-items-center rounded-sm focus-ring">
      <img src="/logos/signatrak-mark-color.svg" alt="SignaTrak" height="28" class="h-7 w-auto" />
    </a>
    <st-org-menu variant="bar" class="min-w-0 flex-1" />
    <st-palette-button [compact]="true" />
    <st-notification-bell />
    <st-account-menu variant="bar" />
  `,
})
export class PhoneBar {}

interface Tab {
  id: string;
  label: MessageKey;
  icon: IconName;
  path: string;
}

const TABS: Tab[] = [
  { id: 'envelopes', label: 'envelopes.title', icon: 'inbox', path: '/' },
  { id: 'templates', label: 'templates.title', icon: 'layout', path: '/plantillas' },
];

/**
 * Below 768 px: Sobres, Plantillas and Más at the bottom, in thumb reach.
 * Más opens the full list of destinations as a sheet.
 */
@Component({
  selector: 'st-bottom-tabs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, NavList, RouterLink, TranslatePipe],
  host: {
    class:
      'fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface-raised pb-[env(safe-area-inset-bottom)]',
    '(click)': 'closeOnBackdrop($event)',
    style: 'view-transition-name: st-tabs',
  },
  template: `
    <nav [attr.aria-label]="'shell.nav.label' | t">
      <ul class="grid grid-cols-3">
        @for (tab of tabs; track tab.id) {
          <li>
            <a
              class="flex h-14 flex-col items-center justify-center gap-0.5 text-caption focus-ring"
              [class]="current() === tab.id ? 'text-brand' : 'text-ink-muted'"
              [routerLink]="tab.path"
              [attr.aria-current]="current() === tab.id ? 'page' : null"
              [attr.data-tab]="tab.id"
            >
              <st-icon [name]="tab.icon" />
              {{ tab.label | t }}
            </a>
          </li>
        }
        <li>
          <button
            type="button"
            class="flex h-14 w-full flex-col items-center justify-center gap-0.5 text-caption text-ink-muted focus-ring"
            aria-haspopup="dialog"
            [attr.aria-expanded]="moreOpen()"
            (click)="openMore()"
            data-tab="more"
          >
            <st-icon name="menu" />
            {{ 'shell.more' | t }}
          </button>
        </li>
      </ul>
    </nav>
    <dialog
      #sheet
      data-sheet
      class="mx-0 mt-auto mb-0 max-h-[85dvh] w-full max-w-none rounded-t-lg border-t border-line bg-surface p-0 text-ink shadow-float backdrop:bg-ink/40"
      aria-labelledby="st-more-title"
      (close)="moreOpen.set(false)"
    >
      <div class="flex items-center justify-between px-4 pt-4 pb-2">
        <h2 id="st-more-title" class="text-heading-md">{{ 'shell.more' | t }}</h2>
        <button
          type="button"
          class="grid size-10 place-items-center rounded-md focus-ring hover:bg-surface-sunken"
          [attr.aria-label]="'action.close' | t"
          (click)="sheet.close()"
        >
          <st-icon name="x" />
        </button>
      </div>
      <div class="px-2 pb-6">
        <st-nav-list (navigated)="sheet.close()" />
      </div>
    </dialog>
  `,
})
export class BottomTabs {
  private readonly router = inject(Router);
  private readonly sheet = viewChild.required<ElementRef<HTMLDialogElement>>('sheet');

  protected readonly tabs = TABS;
  protected readonly moreOpen = signal(false);

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly current = computed(() => {
    const path = this.url().split(/[?#]/)[0];
    if (path === '/' || path === '') return 'envelopes';
    if (path.startsWith('/plantillas')) return 'templates';
    return null;
  });

  protected openMore(): void {
    this.sheet().nativeElement.showModal();
    this.moreOpen.set(true);
  }

  /** A tap on the dimmed backdrop lands on the dialog element itself. */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.sheet().nativeElement) this.sheet().nativeElement.close();
  }
}
