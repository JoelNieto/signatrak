import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';

/**
 * The full electronic-signature terms linked from the consent box (FR-04-020).
 * The wording still needs review by Panamanian counsel before launch
 * (FRD-04 "Decisions").
 */
@Component({
  selector: 'st-signing-terms-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <main class="mx-auto min-h-dvh max-w-3xl bg-surface p-6">
      <h1 class="text-heading-lg">{{ 'sign.terms.title' | t }}</h1>
      <div class="mt-4 flex flex-col gap-3 text-body">
        <p>{{ 'sign.terms.body1' | t }}</p>
        <p>{{ 'sign.terms.body2' | t }}</p>
        <p>{{ 'sign.terms.body3' | t }}</p>
      </div>
    </main>
  `,
})
export class SigningTermsPage {}
