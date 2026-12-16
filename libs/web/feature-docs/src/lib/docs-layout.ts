import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { TranslatePipe } from '@signatrak/web/ui';
import { GUIDES } from './guides';

/**
 * FR-08-073: one layout for the guides and the API reference, public and
 * without an account. The header switches between guides and reference; the
 * guides also list everything in a side navigation (guides, then reference).
 */
@Component({
  selector: 'st-docs-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterOutlet, TranslatePipe],
  template: `
    <div class="flex min-h-dvh flex-col bg-surface">
      <header class="sticky top-0 z-20 border-b border-line bg-surface">
        <div class="flex h-14 items-center gap-4 px-4 sm:px-6">
          <!-- Final artwork only (design system: never retype the wordmark). -->
          <a routerLink="/docs" class="focus-ring flex items-center gap-3 rounded-sm">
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
            <span class="hidden text-label text-ink-muted sm:inline">{{
              'docs.nav.label' | t
            }}</span>
          </a>
          <nav class="flex flex-1 items-center gap-1" [attr.aria-label]="'docs.menu' | t">
            <a
              routerLink="/docs/primeros-pasos"
              class="focus-ring rounded-md px-3 py-1.5 text-label"
              [class]="
                onReference() ? 'text-ink-muted hover:text-ink' : 'bg-brand-subtle text-brand'
              "
              [attr.aria-current]="onReference() ? null : 'page'"
              data-docs-tab="guides"
              >{{ 'docs.nav.guides' | t }}</a
            >
            <a
              routerLink="/docs/api"
              class="focus-ring rounded-md px-3 py-1.5 text-label"
              [class]="
                onReference() ? 'bg-brand-subtle text-brand' : 'text-ink-muted hover:text-ink'
              "
              [attr.aria-current]="onReference() ? 'page' : null"
              data-docs-tab="reference"
              >{{ 'docs.nav.apiReference' | t }}</a
            >
          </nav>
          <a routerLink="/" class="focus-ring hidden rounded-sm text-label text-brand sm:inline">
            {{ 'docs.backToApp' | t }}
          </a>
        </div>
      </header>
      <router-outlet />
    </div>
  `,
})
export class DocsLayout {
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  protected readonly onReference = computed(() => this.url().startsWith('/docs/api'));
}

/** The side navigation of the guides (FR-08-073). */
@Component({
  selector: 'st-docs-nav',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, TranslatePipe],
  template: `
    <nav [attr.aria-label]="'docs.menu' | t" class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <p class="px-3 text-caption uppercase tracking-wide text-ink-muted">
          {{ 'docs.nav.guides' | t }}
        </p>
        @for (g of guides; track g.slug) {
          <a
            [routerLink]="['/docs', g.slug]"
            routerLinkActive="bg-brand-subtle text-brand"
            ariaCurrentWhenActive="page"
            class="focus-ring rounded-md px-3 py-1.5 text-body text-ink hover:bg-surface-sunken"
            [attr.data-guide-link]="g.slug"
            >{{ g.title | t }}</a
          >
        }
      </div>
      <div class="flex flex-col gap-1">
        <p class="px-3 text-caption uppercase tracking-wide text-ink-muted">
          {{ 'docs.nav.reference' | t }}
        </p>
        <a
          routerLink="/docs/api"
          class="focus-ring rounded-md px-3 py-1.5 text-body text-ink hover:bg-surface-sunken"
          >{{ 'docs.nav.apiReference' | t }}</a
        >
      </div>
    </nav>
  `,
})
export class DocsNav {
  protected readonly guides = GUIDES;
}
