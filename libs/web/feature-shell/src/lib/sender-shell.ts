import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import {
  ActivatedRouteSnapshot,
  NavigationEnd,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EnvelopeLiveUpdates } from '@signatrak/web/data-access';
import { IconComponent, ToastsComponent, TranslatePipe } from '@signatrak/web/ui';
import { CommandPalette, CommandPaletteState } from './command-palette';
import { BottomTabs, PhoneBar } from './phone-nav';
import { ShellLayout } from './shell-layout';
import { Sidebar } from './sidebar';

/** Route data read by the shell. */
export interface ShellRouteData {
  /** `focus`: the editors take the whole window, with only a Cerrar bar. */
  shell?: 'focus';
  /** Where Cerrar goes in focus mode. */
  closeTo?: string;
}

function deepest(snapshot: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
  let route = snapshot;
  while (route.firstChild) route = route.firstChild;
  return route;
}

/**
 * The member app's frame (tú). The signer ceremony and the account screens
 * have their own layouts. One router outlet for every mode, so switching
 * between the sidebar and focus mode never re-creates the page.
 */
@Component({
  selector: 'st-sender-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BottomTabs,
    CommandPalette,
    IconComponent,
    PhoneBar,
    RouterLink,
    RouterOutlet,
    Sidebar,
    ToastsComponent,
    TranslatePipe,
  ],
  template: `
    <a
      href="#st-main"
      class="sr-only z-50 rounded-md bg-surface-raised px-4 py-2 text-label shadow-float focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      (click)="skipToMain($event)"
      >{{ 'shell.skipToContent' | t }}</a
    >
    <div class="flex min-h-dvh">
      @if (!focus() && layout.mode() !== 'phone') {
        <st-sidebar />
      }
      <div class="flex min-w-0 flex-1 flex-col">
        @if (focus()) {
          <header
            class="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-3 border-b border-line bg-surface-raised px-3"
            style="view-transition-name: st-focus-bar"
            data-focus-bar
          >
            <a
              [routerLink]="closeTo()"
              class="flex h-9 items-center gap-2 rounded-md px-2 text-label text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
              data-close-focus
            >
              <st-icon name="x" />
              {{ 'shell.closeEditor' | t }}
            </a>
            <img
              src="/logos/signatrak-mark-color.svg"
              alt=""
              height="24"
              class="ml-auto h-6 w-auto"
            />
          </header>
        } @else if (layout.mode() === 'phone') {
          <st-phone-bar />
        }
        <main
          id="st-main"
          tabindex="-1"
          class="flex-1 outline-none"
          [class.pb-20]="!focus() && layout.mode() === 'phone'"
        >
          <router-outlet />
        </main>
      </div>
    </div>
    @if (!focus() && layout.mode() === 'phone') {
      <st-bottom-tabs />
    }
    <st-command-palette />
    <st-toasts />
  `,
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class SenderShell {
  protected readonly layout = inject(ShellLayout);
  private readonly palette = inject(CommandPaletteState);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  private readonly data = signal<ShellRouteData>({});
  protected readonly focus = computed(() => this.data().shell === 'focus');
  protected readonly closeTo = computed(() => this.data().closeTo ?? '/');

  constructor() {
    // FR-03-060: lists and sidebar counts follow changes made anywhere in the organization.
    inject(EnvelopeLiveUpdates).watchLists(inject(DestroyRef));

    this.read();
    let first = true;
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.read();
        if (first) {
          first = false;
          return;
        }
        this.focusHeading();
      });
  }

  private read(): void {
    this.data.set(deepest(this.router.routerState.snapshot.root).data as ShellRouteData);
  }

  /**
   * Audit finding A2: after an in-app navigation, focus moves to the new
   * page's heading so screen readers announce it (falls back to <main>).
   */
  private focusHeading(): void {
    afterNextRender(
      () => {
        const main = this.host.nativeElement.querySelector('#st-main') as HTMLElement | null;
        if (!main || main.contains(document.activeElement)) return;
        const heading = main.querySelector('h1') as HTMLElement | null;
        const target = heading ?? main;
        if (heading && !heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  /** Ctrl K / ⌘K opens the command palette from anywhere in the member app. */
  protected onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.palette.toggle();
    }
  }

  protected skipToMain(event: Event): void {
    event.preventDefault();
    (this.host.nativeElement.querySelector('#st-main') as HTMLElement | null)?.focus();
  }
}
