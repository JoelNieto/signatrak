import {
  ChangeDetectionStrategy,
  Component,
  Directive,
  ElementRef,
  afterNextRender,
  inject,
  Injector,
  input,
  signal,
} from '@angular/core';

/**
 * Menu button (WAI-ARIA APG "menu button"): the trigger opens a list of
 * actions; arrow keys move between them, Escape closes and returns focus.
 *
 * ```html
 * <st-menu [label]="'shell.accountMenu' | t" panelClass="w-64">
 *   <button stMenuTrigger stButton>…</button>
 *   <a stMenuItem routerLink="/perfil">Mi perfil</a>
 * </st-menu>
 * ```
 * A trigger inside a wrapper (a split button) goes in an element marked
 * `stMenuAnchor`, so it is projected outside the panel.
 */
@Component({
  selector: 'st-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'relative block',
    '(document:click)': 'closeOnOutside($event)',
    '(keydown)': 'onKeydown($event)',
  },
  template: `
    <ng-content select="[stMenuTrigger], [stMenuAnchor]" />
    <div
      [id]="panelId"
      role="menu"
      [attr.aria-label]="label()"
      [hidden]="!open()"
      class="absolute z-30 flex min-w-48 flex-col rounded-lg border border-line bg-surface-raised p-1 shadow-float"
      [class]="placementClass() + ' ' + panelClass()"
      data-menu-panel
    >
      <ng-content />
    </div>
  `,
})
export class MenuComponent {
  private static next = 0;
  readonly panelId = `st-menu-${MenuComponent.next++}`;
  readonly label = input.required<string>();
  /** Where the panel opens, relative to the trigger. */
  readonly placement = input<'below-start' | 'below-end' | 'above-start' | 'above-end' | 'side'>(
    'below-start',
  );
  readonly panelClass = input('');
  readonly open = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private trigger: HTMLElement | null = null;

  protected placementClass(): string {
    switch (this.placement()) {
      case 'below-end':
        return 'right-0 top-full mt-1';
      case 'above-start':
        return 'left-0 bottom-full mb-1';
      case 'above-end':
        return 'right-0 bottom-full mb-1';
      case 'side':
        return 'left-full top-0 ml-2';
      default:
        return 'left-0 top-full mt-1';
    }
  }

  register(trigger: HTMLElement): void {
    this.trigger = trigger;
  }

  toggle(focus: 'first' | 'last' = 'first'): void {
    if (this.open()) this.close(true);
    else this.show(focus);
  }

  show(focus: 'first' | 'last' = 'first'): void {
    this.open.set(true);
    afterNextRender(
      () => {
        const items = this.items();
        (focus === 'first' ? items[0] : items[items.length - 1])?.focus();
      },
      { injector: this.injector },
    );
  }

  close(returnFocus: boolean): void {
    if (!this.open()) return;
    this.open.set(false);
    if (returnFocus) this.trigger?.focus();
  }

  private items(): HTMLElement[] {
    const panel = this.host.nativeElement.querySelector(`#${this.panelId}`);
    if (!panel) return [];
    return Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
      (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true',
    );
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (!this.open()) return;
    const items = this.items();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(index + 1);
      case 'ArrowUp':
        return move(index - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(items.length - 1);
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        return this.close(true);
      case 'Tab':
        return this.close(false);
    }
  }

  protected closeOnOutside(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.close(false);
    }
  }
}

/** The button that opens an `st-menu`. */
@Directive({
  selector: '[stMenuTrigger]',
  host: {
    'aria-haspopup': 'menu',
    '[attr.aria-expanded]': 'menu.open()',
    '[attr.aria-controls]': 'menu.panelId',
    '(click)': 'menu.toggle()',
    '(keydown.arrowDown)': 'openAt($event, "first")',
    '(keydown.arrowUp)': 'openAt($event, "last")',
  },
})
export class MenuTriggerDirective {
  protected readonly menu = inject(MenuComponent);

  constructor() {
    this.menu.register(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
  }

  protected openAt(event: Event, focus: 'first' | 'last'): void {
    event.preventDefault();
    this.menu.show(focus);
  }
}

/** One action in an `st-menu`; choosing it closes the menu. */
@Directive({
  selector: '[stMenuItem]',
  host: {
    role: 'menuitem',
    tabindex: '-1',
    class:
      'flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-left text-body-sm hover:bg-surface-sunken focus-ring focus:bg-surface-sunken',
    '[class.text-ink]': "tone() !== 'danger'",
    '[class.text-danger]': "tone() === 'danger'",
    '(click)': 'menu.close(false)',
  },
})
export class MenuItemDirective {
  protected readonly menu = inject(MenuComponent);
  /** `danger` for destructive actions (Anular, Quitar). */
  readonly tone = input<'default' | 'danger'>('default');
}
