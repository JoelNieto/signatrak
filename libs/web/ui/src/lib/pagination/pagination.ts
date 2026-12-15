import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { translate } from '@signatrak/shared/i18n';
import { IconComponent } from '../icon/icon';
import { TranslatePipe } from '../i18n/t.pipe';

/**
 * The page numbers to show: always the first and last, the current one with a
 * neighbour on each side, and `gap` where pages are skipped. Short lists show
 * every page. 1-based.
 */
export function pageWindow(page: number, count: number): (number | 'gap')[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const current = Math.min(Math.max(page, 1), count);
  // Near either end, show five pages on that side so the list keeps one length.
  const from = current <= 4 ? 2 : current >= count - 3 ? count - 4 : current - 1;
  const to = current <= 4 ? 5 : current >= count - 3 ? count - 1 : current + 1;
  const middle = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [
    1,
    ...(from > 2 ? ['gap' as const] : []),
    ...middle,
    ...(to < count - 1 ? ['gap' as const] : []),
    count,
  ];
}

/**
 * Pagination under a table: "26–50 de 112" and the pages, with previous and
 * next. Shows nothing when everything fits on one page.
 *
 * ```html
 * <st-pagination [page]="page()" [pageSize]="25" [total]="total()" (pageChange)="page.set($event)" />
 * ```
 */
@Component({
  selector: 'st-pagination',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, TranslatePipe],
  template: `
    @if (pageCount() > 1) {
      <nav
        class="flex flex-wrap items-center justify-between gap-3 text-body-sm"
        [attr.aria-label]="'pagination.label' | t"
        data-pagination
      >
        <p class="text-ink-muted tabular-nums" aria-live="polite" data-pagination-range>
          {{ range() }}
        </p>
        <ul class="flex items-center gap-1" role="list">
          <li>
            <button
              type="button"
              class="grid size-9 place-items-center rounded-md text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink disabled:pointer-events-none disabled:opacity-40"
              [attr.aria-label]="'pagination.previous' | t"
              [disabled]="current() === 1"
              (click)="go(current() - 1)"
              data-page-prev
            >
              <st-icon name="chevron-left" [size]="16" />
            </button>
          </li>
          @for (p of pages(); track $index) {
            <li>
              @if (p === 'gap') {
                <span class="grid size-9 place-items-center text-ink-muted" aria-hidden="true"
                  >…</span
                >
              } @else {
                <button
                  type="button"
                  class="grid h-9 min-w-9 place-items-center rounded-md px-2 tabular-nums focus-ring"
                  [class]="
                    p === current()
                      ? 'bg-brand-subtle font-medium text-brand'
                      : 'text-ink hover:bg-surface-sunken'
                  "
                  [attr.aria-label]="'pagination.page' | t: { n: p }"
                  [attr.aria-current]="p === current() ? 'page' : null"
                  (click)="go(p)"
                >
                  {{ p }}
                </button>
              }
            </li>
          }
          <li>
            <button
              type="button"
              class="grid size-9 place-items-center rounded-md text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink disabled:pointer-events-none disabled:opacity-40"
              [attr.aria-label]="'pagination.next' | t"
              [disabled]="current() === pageCount()"
              (click)="go(current() + 1)"
              data-page-next
            >
              <st-icon name="chevron-left" [size]="16" class="rotate-180" />
            </button>
          </li>
        </ul>
      </nav>
    }
  `,
})
export class PaginationComponent {
  /** 1-based. */
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly total = input.required<number>();
  readonly pageChange = output<number>();

  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.total() / this.pageSize())),
  );
  protected readonly current = computed(() => Math.min(Math.max(this.page(), 1), this.pageCount()));
  protected readonly pages = computed(() => pageWindow(this.current(), this.pageCount()));
  protected readonly range = computed(() => {
    const from = (this.current() - 1) * this.pageSize() + 1;
    return translate('pagination.range', {
      desde: from,
      hasta: Math.min(from + this.pageSize() - 1, this.total()),
      total: this.total(),
    });
  });

  protected go(page: number): void {
    if (page !== this.current()) this.pageChange.emit(page);
  }
}
