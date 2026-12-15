import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { signerTone, TranslatePipe } from '@signatrak/web/ui';
import { translate } from '@signatrak/shared/i18n';
import { SENDER, type EditorField } from './field-editor-state';
import type { NavPage } from './page-navigation';
import { PageImage } from './page-image';

/** What a thumbnail needs of a field: where it is and whose it is. */
export type NavField = Pick<
  EditorField,
  'documentId' | 'page' | 'recipientId' | 'x' | 'y' | 'width' | 'height'
> & { key?: string; id?: string | null };

interface DocumentGroup {
  documentId: string;
  name: string;
  pages: NavPage[];
}

/**
 * The page rail beside the field editor: every page as a thumbnail, grouped by
 * document, with its fields drawn in their signer's colour so empty pages and
 * misplaced fields show at a glance. Choosing a page scrolls the editor to it.
 */
@Component({
  selector: 'st-page-navigator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageImage, TranslatePipe],
  host: { class: 'block' },
  template: `
    <nav
      [attr.aria-label]="'fields.pages' | t"
      class="p-3"
      [class]="layout() === 'grid' ? 'flex flex-wrap gap-x-8 gap-y-5' : 'flex flex-col gap-5'"
    >
      @for (group of groups(); track group.documentId) {
        <section class="flex min-w-0 max-w-full flex-col gap-2" [attr.aria-label]="group.name">
          @if (groups().length > 1 || layout() === 'grid') {
            <h3 class="truncate px-1 text-caption text-ink-muted" [title]="group.name">
              {{ group.name }}
            </h3>
          }
          <ol
            [class]="
              layout() === 'grid' ? 'flex flex-wrap gap-3 [&>li]:w-32' : 'flex flex-col gap-3'
            "
          >
            @for (p of group.pages; track p.index) {
              <li>
                <button
                  type="button"
                  class="group flex w-full flex-col items-center gap-1 rounded-sm p-1 focus-ring"
                  [attr.aria-current]="p.index === current() ? 'page' : null"
                  [attr.aria-label]="thumbLabel(p)"
                  [attr.data-thumb]="p.index"
                  (click)="pick.emit(p.index)"
                >
                  <span
                    class="relative block w-full overflow-hidden border bg-surface transition-shadow duration-(--motion-fast)"
                    [class]="
                      p.index === current()
                        ? 'border-brand ring-2 ring-brand'
                        : 'border-line group-hover:border-line-control'
                    "
                    [style.aspect-ratio]="p.size.width + ' / ' + p.size.height"
                  >
                    <st-page-image [documentId]="p.documentId" [page]="p.page" />
                    <!-- The page's fields, where they sit, in their signer's colour. -->
                    @for (f of fieldsOn(p); track $index) {
                      <span
                        class="absolute rounded-[1px] border"
                        [class]="tone(f)"
                        [style.left.%]="(f.x / p.size.width) * 100"
                        [style.top.%]="(f.y / p.size.height) * 100"
                        [style.width.%]="(f.width / p.size.width) * 100"
                        [style.height.%]="(f.height / p.size.height) * 100"
                        aria-hidden="true"
                      ></span>
                    }
                  </span>
                  <span
                    class="text-caption tabular-nums"
                    [class]="p.index === current() ? 'font-medium text-brand' : 'text-ink-muted'"
                    aria-hidden="true"
                    >{{ p.page }}</span
                  >
                </button>
              </li>
            }
          </ol>
        </section>
      }
    </nav>
  `,
})
export class PageNavigator {
  readonly pages = input.required<readonly NavPage[]>();
  readonly fields = input.required<readonly NavField[]>();
  /** The signer colour of each recipient (or role) id. */
  readonly colours = input.required<ReadonlyMap<string, string | null | undefined>>();
  /** The page the editor shows, by its index across documents; -1 for none (the review's grid). */
  readonly current = input(0);
  /** `rail`: one column beside the editor. `grid`: every page at once, as in Revisar y enviar. */
  readonly layout = input<'rail' | 'grid'>('rail');
  readonly pick = output<number>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly groups = computed<DocumentGroup[]>(() => {
    const groups: DocumentGroup[] = [];
    for (const p of this.pages()) {
      const last = groups.at(-1);
      if (last?.documentId === p.documentId) last.pages.push(p);
      else groups.push({ documentId: p.documentId, name: p.documentName, pages: [p] });
    }
    return groups;
  });

  /** Fields per page, keyed "documentId:page". */
  private readonly byPage = computed(() => {
    const map = new Map<string, NavField[]>();
    for (const f of this.fields()) {
      const key = `${f.documentId}:${f.page}`;
      map.set(key, [...(map.get(key) ?? []), f]);
    }
    return map;
  });

  constructor() {
    // Keep the current page's thumbnail in sight as the editor scrolls.
    afterRenderEffect(() => {
      if (this.layout() !== 'rail') return;
      const index = this.current();
      const thumb = this.host.nativeElement.querySelector(`[data-thumb="${index}"]`);
      thumb?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  protected fieldsOn(p: NavPage): NavField[] {
    return this.byPage().get(`${p.documentId}:${p.page}`) ?? [];
  }

  protected tone(f: NavField): string {
    // FR-05-050: sender fields in the neutral colour the editor gives them.
    if (f.recipientId === SENDER) return 'border-ink-muted bg-surface-raised';
    const t = signerTone(this.colours().get(f.recipientId) ?? null);
    return `${t.border} ${t.fill}`;
  }

  protected thumbLabel(p: NavPage): string {
    const n = this.fieldsOn(p).length;
    const count = n === 1 ? translate('fields.countOne') : translate('fields.count', { n });
    return translate('fields.thumb', {
      n: p.page,
      total: p.pageCount,
      documento: p.documentName,
      campos: count,
    });
  }
}
