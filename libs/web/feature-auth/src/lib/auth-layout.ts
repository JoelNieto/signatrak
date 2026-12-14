import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey } from '@signatrak/shared/i18n';

/** The card every account screen sits in: logo, title, content (FRD-01 "Screens"). */
@Component({
  selector: 'st-auth-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <div class="flex min-h-dvh flex-col items-center bg-surface-sunken px-4 py-10 sm:py-16">
      <!-- Final artwork only (design system: never retype the wordmark). -->
      <img
        src="/logos/signatrak-horizontal-color.svg"
        alt="SignaTrak"
        height="32"
        class="h-8 w-auto dark:hidden"
      />
      <img
        src="/logos/signatrak-horizontal-on-dark.svg"
        alt="SignaTrak"
        height="32"
        class="hidden h-8 w-auto dark:block"
      />
      <main class="mt-8 w-full max-w-md rounded-lg border border-line bg-surface p-6 sm:p-8">
        <h1 class="text-heading-md">{{ heading() | t }}</h1>
        <ng-content />
      </main>
    </div>
  `,
})
export class AuthLayout {
  readonly heading = input.required<MessageKey>();
}
