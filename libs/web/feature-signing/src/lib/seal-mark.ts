import { ChangeDetectionStrategy, Component } from '@angular/core';

/** The certified seal (XR-13): Seal Gold, used only where a copy is sealed. Decorative. */
@Component({
  selector: 'st-seal-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex shrink-0', 'aria-hidden': 'true' },
  template: `
    <svg viewBox="0 0 20 20" class="size-full fill-seal">
      <path
        d="M10 1.5l2.2 1.6 2.7-.1.8 2.6 2.2 1.6-.9 2.6.9 2.6-2.2 1.6-.8 2.6-2.7-.1L10 18.5l-2.2-1.6-2.7.1-.8-2.6-2.2-1.6.9-2.6-.9-2.6 2.2-1.6.8-2.6 2.7.1L10 1.5zm-1.2 11.3l5-5-1.1-1.1-3.9 3.9-1.8-1.8-1.1 1.1 2.9 2.9z"
      />
    </svg>
  `,
})
export class SealMark {}
