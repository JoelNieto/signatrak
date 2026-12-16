import { HttpClient } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  ViewEncapsulation,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { translate } from '@signatrak/shared/i18n';
import { TranslatePipe } from '@signatrak/web/ui';
import { DocsNav } from './docs-layout';
import { DOCS_CONTENT, guideBySlug } from './guides';
import { renderGuide, type RenderedGuide } from './markdown';

type View =
  | { kind: 'loading' }
  | { kind: 'ready'; guide: RenderedGuide }
  | { kind: 'notFound' }
  | { kind: 'error' };

/**
 * One written guide (FR-08-069..072): Markdown from the repo, rendered here.
 * Developers are addressed as tú, like senders.
 */
@Component({
  selector: 'st-guide-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The rendered Markdown is not part of this template, so its styles cannot be scoped.
  encapsulation: ViewEncapsulation.None,
  imports: [DocsNav, TranslatePipe],
  styleUrl: './prose.css',
  // Links inside the rendered guide; delegated, since the Markdown has no Angular bindings.
  host: { '(click)': 'follow($event)' },
  template: `
    <div class="mx-auto flex w-full max-w-7xl flex-1 gap-8 px-4 py-6 sm:px-6 lg:py-10">
      <aside class="hidden w-56 shrink-0 md:block">
        <div class="sticky top-24"><st-docs-nav /></div>
      </aside>
      <main class="min-w-0 flex-1" aria-live="polite">
        @switch (view().kind) {
          @case ('loading') {
            <p class="text-body text-ink-muted" role="status">{{ 'docs.loading' | t }}</p>
          }
          @case ('notFound') {
            <p class="text-body" data-docs-missing>{{ 'docs.notFound' | t }}</p>
          }
          @case ('error') {
            <p class="text-body text-danger" role="alert">{{ 'docs.loadFailed' | t }}</p>
          }
          @case ('ready') {
            <article
              class="st-prose max-w-3xl"
              [innerHTML]="html()"
              data-guide
            ></article>
          }
        }
        <div class="mt-10 md:hidden"><st-docs-nav /></div>
      </main>
      @if (sections().length > 1) {
        <aside class="hidden w-52 shrink-0 xl:block">
          <nav class="sticky top-24 flex flex-col gap-1" [attr.aria-label]="'docs.onThisPage' | t">
            @for (s of sections(); track s.id) {
              <a
                [href]="'#' + s.id"
                (click)="jump($event, s.id)"
                class="focus-ring rounded-sm py-1 text-caption text-ink-muted hover:text-ink"
                >{{ s.text }}</a
              >
            }
          </nav>
        </aside>
      }
    </div>
  `,
})
export class GuidePage {
  /** Route parameter (component input binding). */
  readonly slug = input.required<string>();

  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly title = inject(Title);

  protected readonly view = signal<View>({ kind: 'loading' });
  protected readonly html = computed(() => {
    const v = this.view();
    return v.kind === 'ready' ? v.guide.html : '';
  });
  protected readonly sections = computed(() => {
    const v = this.view();
    return v.kind === 'ready' ? v.guide.sections : [];
  });

  constructor() {
    effect(() => void this.load(this.slug()));
  }

  private async load(slug: string): Promise<void> {
    const guide = guideBySlug(slug);
    if (!guide) {
      this.view.set({ kind: 'notFound' });
      return;
    }
    this.title.setTitle(`${translate(guide.title)} · ${translate('title.docs')} · SignaTrak`);
    this.view.set({ kind: 'loading' });
    try {
      const markdown = await firstValueFrom(
        this.http.get(`${DOCS_CONTENT}/${guide.slug}.md`, { responseType: 'text' }),
      );
      if (this.slug() === slug) this.view.set({ kind: 'ready', guide: renderGuide(markdown) });
    } catch {
      if (this.slug() === slug) this.view.set({ kind: 'error' });
    }
  }

  /** Links between guides stay in the app instead of reloading the page. */
  protected follow(event: MouseEvent): void {
    const link = (event.target as HTMLElement | null)?.closest('[data-guide] a');
    const href = link?.getAttribute('href');
    if (!href || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    if (href.startsWith('#')) {
      this.jump(event, href.slice(1));
    } else if (href.startsWith('/') && !href.startsWith('//')) {
      event.preventDefault();
      void this.router.navigateByUrl(href);
    }
  }

  protected jump(event: Event, id: string): void {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    history.replaceState(history.state, '', `#${id}`);
  }
}
