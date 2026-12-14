import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { IconComponent, TranslatePipe } from '@signatrak/web/ui';
import { CommandPaletteState, shortcutLabel } from './command-palette';

/** Opens the command palette: a search field in the sidebar, an icon in the rail and phone bar. */
@Component({
  selector: 'st-palette-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, TranslatePipe],
  template: `
    <button
      type="button"
      class="flex items-center rounded-md text-body-sm text-ink-muted focus-ring hover:text-ink"
      [class]="
        compact()
          ? 'size-10 justify-center hover:bg-surface-sunken'
          : 'h-10 w-full gap-2 border border-line bg-surface px-3 hover:border-line-control'
      "
      aria-haspopup="dialog"
      [attr.aria-keyshortcuts]="shortcut === '⌘K' ? 'Meta+K' : 'Control+K'"
      [attr.aria-label]="compact() ? ('palette.open' | t) : null"
      [title]="compact() ? ('palette.open' | t) + ' (' + shortcut + ')' : ''"
      (click)="palette.toggle()"
      data-palette-open
    >
      <st-icon name="search" />
      @if (!compact()) {
        <span class="flex-1 text-left">{{ 'palette.open' | t }}</span>
        <kbd class="rounded-sm border border-line px-1.5 text-caption" aria-hidden="true">{{
          shortcut
        }}</kbd>
      }
    </button>
  `,
})
export class PaletteButton {
  readonly compact = input(false);
  protected readonly palette = inject(CommandPaletteState);
  protected readonly shortcut = shortcutLabel(
    inject(DOCUMENT).defaultView?.navigator.platform ?? '',
  );
}
