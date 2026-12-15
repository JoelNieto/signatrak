import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { injectQuery } from '@tanstack/angular-query';
import { translate } from '@signatrak/shared/i18n';
import { EnvelopeQueries, MemberSession } from '@signatrak/web/data-access';
import { IconComponent, TranslatePipe } from '@signatrak/web/ui';
import { activeRole } from './active-organization';
import { currentNavId, navSections, type NavItem } from './nav-items';

/**
 * The destinations: Sobres (with what waits for this member's signature),
 * Plantillas, and the organization pages. The sidebar shows it full or as a rail of icons; the
 * phone's Más sheet shows it full.
 */
@Component({
  selector: 'st-nav-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, RouterLink, TranslatePipe],
  template: `
    @for (section of sections(); track section.id) {
      <div class="flex flex-col gap-0.5" [class.mt-4]="!$first">
        @if (section.label && !compact()) {
          <h2
            class="px-2.5 pb-1 text-caption text-ink-muted uppercase"
            [id]="'st-nav-' + section.id"
          >
            {{ section.label | t }}
          </h2>
        } @else if (!$first) {
          <hr class="mx-2.5 mb-2 border-line" />
        }
        <ul
          class="flex flex-col gap-0.5"
          [attr.aria-labelledby]="section.label && !compact() ? 'st-nav-' + section.id : null"
        >
          @for (item of section.items; track item.id) {
            <li>
              <a
                class="group relative flex h-10 items-center gap-2.5 rounded-md text-label focus-ring"
                [class]="
                  (compact() ? 'justify-center px-0 ' : 'px-2.5 ') +
                  (item.id === current()
                    ? 'bg-brand-subtle text-brand'
                    : 'text-ink-muted hover:bg-surface-sunken hover:text-ink')
                "
                [routerLink]="item.path"
                [queryParams]="item.queryParams ?? null"
                [attr.aria-current]="item.id === current() ? 'page' : null"
                [attr.aria-label]="compact() ? accessibleName(item) : null"
                [title]="compact() ? accessibleName(item) : ''"
                [attr.data-nav]="item.id"
                (click)="navigated.emit()"
              >
                <st-icon [name]="item.icon" />
                @if (!compact()) {
                  <span class="min-w-0 flex-1 truncate">{{ item.label | t }}</span>
                }
                @if (countOf(item); as n) {
                  @if (compact()) {
                    @if (item.urgent) {
                      <span
                        class="absolute top-1.5 right-2.5 size-2 rounded-full bg-brand"
                        aria-hidden="true"
                      ></span>
                    }
                  } @else {
                    <span
                      class="min-w-6 rounded-pill px-1.5 text-center text-caption"
                      [class]="
                        item.urgent ? 'bg-brand text-on-brand' : 'bg-surface-sunken text-ink-muted'
                      "
                      aria-hidden="true"
                      data-nav-count
                      >{{ n > 999 ? '999+' : n }}</span
                    >
                    <span class="sr-only">{{
                      item.countLabel ?? 'shell.nav.count' | t: { n }
                    }}</span>
                  }
                }
              </a>
            </li>
          }
        </ul>
      </div>
    }
  `,
})
export class NavList {
  /** Icons only, names on hover and for screen readers. */
  readonly compact = input(false);
  readonly navigated = output<void>();

  private readonly session = inject(MemberSession);
  private readonly router = inject(Router);
  private readonly queries = inject(EnvelopeQueries);

  protected readonly counts = injectQuery(() => this.queries.counts());
  protected readonly sections = computed(() => navSections(activeRole(this.session.member())));

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly current = computed(() => {
    const tree = this.router.parseUrl(this.url());
    const path = '/' + (tree.root.children['primary']?.segments.map((s) => s.path).join('/') ?? '');
    return currentNavId(path);
  });

  protected countOf(item: NavItem): number {
    const counts = this.counts.data();
    return item.countKey && counts ? counts[item.countKey] : 0;
  }

  protected accessibleName(item: NavItem): string {
    const label = translate(item.label);
    const n = this.countOf(item);
    return n ? `${label}, ${translate(item.countLabel ?? 'shell.nav.count', { n })}` : label;
  }
}
