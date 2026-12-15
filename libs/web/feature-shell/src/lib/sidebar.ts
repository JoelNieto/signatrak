import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent, TranslatePipe } from '@signatrak/web/ui';
import { AccountMenu } from './account-menu';
import { NavList } from './nav-list';
import { NewEnvelopeMenu } from './new-envelope-menu';
import { NotificationBell } from './notification-bell';
import { OrgMenu } from './org-menu';
import { PaletteButton } from './palette-button';
import { ShellLayout } from './shell-layout';

/**
 * Option B of the navigation audit: a 264 px sidebar from 1280 px, a 64 px
 * rail from 768 px (or when the member collapses it).
 */
@Component({
  selector: 'st-sidebar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccountMenu,
    IconComponent,
    NavList,
    NewEnvelopeMenu,
    NotificationBell,
    OrgMenu,
    PaletteButton,
    RouterLink,
    TranslatePipe,
  ],
  host: {
    class:
      // z-30: the sticky sidebar is its own stacking context, so its popovers (bell, menus) can only
      // rise above the page's sticky bars (z-10/z-20) if the sidebar itself sits above the page.
      'sticky top-0 z-30 flex h-dvh shrink-0 flex-col border-r border-line bg-surface-raised transition-[width] duration-200',
    '[class.w-66]': '!compact()',
    '[class.w-16]': 'compact()',
    '[attr.data-compact]': 'compact()',
    // Motion: the sidebar keeps still while pages cross-fade.
    style: 'view-transition-name: st-sidebar',
  },
  template: `
    <div
      class="flex h-16 shrink-0 items-center gap-2"
      [class]="compact() ? 'justify-center' : 'px-4'"
    >
      <!-- Final artwork only (design system: never retype the wordmark). See public/logos/README.md. -->
      <a routerLink="/" class="focus-ring rounded-sm" [class.flex-1]="!compact()">
        @if (compact()) {
          <img
            src="/logos/signatrak-mark-color.svg"
            alt="SignaTrak"
            height="28"
            class="h-7 w-auto"
          />
        } @else {
          <img
            src="/logos/signatrak-horizontal-color.svg"
            alt="SignaTrak"
            height="28"
            class="h-7 w-auto dark:hidden"
          />
          <img
            src="/logos/signatrak-horizontal-on-dark.svg"
            alt="SignaTrak"
            height="28"
            class="hidden h-7 w-auto dark:block"
          />
        }
      </a>
      @if (!compact()) {
        <st-notification-bell placement="side" />
      }
    </div>
    <div
      class="flex shrink-0 flex-col gap-3 pb-3"
      [class]="compact() ? 'items-center px-0' : 'px-3'"
    >
      <st-org-menu [variant]="compact() ? 'compact' : 'full'" />
      <st-new-envelope-menu [compact]="compact()" />
      <st-palette-button [compact]="compact()" />
      @if (compact()) {
        <st-notification-bell placement="side" />
      }
    </div>
    <nav class="min-h-0 flex-1 overflow-y-auto px-2 py-2" [attr.aria-label]="'shell.nav.label' | t">
      <st-nav-list [compact]="compact()" />
    </nav>
    <div
      class="flex shrink-0 flex-col gap-1 border-t border-line p-3"
      [class.items-center]="compact()"
    >
      @if (layout.mode() === 'full') {
        <button
          type="button"
          class="flex h-9 items-center gap-3 rounded-md text-label text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
          [class]="compact() ? 'w-10 justify-center' : 'px-3'"
          [attr.aria-label]="compact() ? ('shell.expand' | t) : null"
          [attr.aria-expanded]="!compact()"
          [title]="compact() ? ('shell.expand' | t) : ''"
          (click)="layout.toggleCollapsed()"
          data-sidebar-toggle
        >
          <st-icon name="panel" />
          @if (!compact()) {
            {{ 'shell.collapse' | t }}
          }
        </button>
      }
      <st-account-menu [variant]="compact() ? 'compact' : 'full'" />
    </div>
  `,
})
export class Sidebar {
  protected readonly layout = inject(ShellLayout);
  protected readonly compact = computed(
    () => this.layout.mode() === 'rail' || this.layout.collapsed(),
  );
}
