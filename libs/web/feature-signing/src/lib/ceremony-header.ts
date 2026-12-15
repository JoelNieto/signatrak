import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';

/**
 * The signer pages' header: the organization's logo and name next to the
 * SignaTrak mark (FR-02-030), its colour on the top edge (FR-02-031), and,
 * during the ceremony, the step progress on the bottom edge.
 */
@Component({
  selector: 'st-ceremony-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  host: { class: 'block' },
  template: `
    <header
      class="relative border-b border-line bg-surface"
      [class.border-t-4]="brandColour()"
      [style.border-top-color]="brandColour()"
      data-ceremony-header
    >
      <div
        class="mx-auto flex h-14 items-center justify-between gap-3 px-4 sm:px-6"
        [class]="column()"
      >
        <span class="flex min-w-0 items-center gap-2">
          @if (logoUrl(); as logo) {
            <img
              [src]="logo"
              [alt]="'org.brand.logoAlt' | t: { organizacion: organizationName() }"
              height="28"
              class="h-7 w-auto max-w-32 object-contain"
              data-org-logo
            />
          }
          <span class="truncate text-label">{{ organizationName() }}</span>
        </span>
        <!-- Final artwork only (design system: never retype the wordmark). -->
        <img src="/logos/signatrak-mark-color.svg" alt="SignaTrak" height="28" class="h-7 w-auto" />
      </div>
      @if (progress() !== null) {
        <!-- The bottom edge is the ceremony's progress; the words are in st-step-indicator. -->
        <span
          aria-hidden="true"
          class="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-brand transition-transform duration-(--motion-slow) ease-(--ease-standard)"
          [style.transform]="'scaleX(' + progress() + ')'"
          data-step-progress
        ></span>
      }
    </header>
  `,
})
export class CeremonyHeader {
  readonly organizationName = input('');
  readonly logoUrl = input<string | null>(null);
  /** FR-02-031: only a colour the server accepted (3:1 on white). */
  readonly brandColour = input<string | null>(null);
  /** The column width of the page below, so the left edges line up. */
  readonly column = input('max-w-xl');
  /** 0..1 during the ceremony; null on pages outside it. */
  readonly progress = input<number | null>(null);
}
