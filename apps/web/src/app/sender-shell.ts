import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

/** App bar for members (tú). The signer ceremony has its own layout. */
@Component({
  selector: 'st-sender-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterOutlet],
  template: `
    <header class="border-b border-line bg-surface">
      <div class="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6">
        <!-- Final artwork only (design system: never retype the wordmark). See public/logos/README.md. -->
        <a routerLink="/" class="focus-ring rounded-sm">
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
        </a>
      </div>
    </header>
    <main>
      <router-outlet />
    </main>
  `,
})
export class SenderShell {}
