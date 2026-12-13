import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';

/**
 * Signer ceremony entry (FRD-04, not yet specified here). Stays lightweight:
 * it must not import @signatrak/web/data-access or TanStack Query; it talks to
 * the token-based REST endpoints with HttpClient only (tech-stack guardrail).
 * Signers are addressed as usted (XR-01); mobile-first at 360 px (XR-08).
 */
@Component({
  selector: 'st-signing-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <main class="mx-auto flex min-h-dvh max-w-3xl flex-col bg-surface-sunken">
      <section class="m-4 rounded-lg border border-line bg-surface p-4 sm:p-6">
        <h1 class="text-heading-md">{{ 'signing.title' | t }}</h1>
        <p class="mt-2 text-body text-ink-muted">{{ 'signing.loading' | t }}</p>
      </section>
      <footer class="mt-auto p-4 text-center text-caption text-ink-muted">
        {{ 'footer.securedBy' | t }}
      </footer>
    </main>
  `,
})
export class SigningPage {
  /** Route param bound via withComponentInputBinding(). */
  readonly token = input.required<string>();
}
