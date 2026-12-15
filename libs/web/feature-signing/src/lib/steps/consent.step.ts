import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import type { Message } from '../signing-messages';

/**
 * Aceptar (FR-04-020): an unchecked box the signer must tick, with a link to
 * the full terms; "Continuar" is enabled only after ticking.
 */
@Component({
  selector: 'st-consent-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, TranslatePipe],
  template: `
    <h1 class="text-heading-lg outline-none" tabindex="-1" data-step-heading>
      {{ 'sign.consentTitle' | t }}
    </h1>
    <p class="mt-4 text-body-lg text-ink-muted">{{ 'sign.consentIntro' | t }}</p>
    <!-- The declaration is the content of this step: set large, and tinted once it is accepted. -->
    <label
      class="mt-6 flex cursor-pointer items-start gap-4 rounded-md border p-5 transition-colors"
      [class]="accepted() ? 'border-brand bg-brand-subtle' : 'border-line-control'"
    >
      <input
        type="checkbox"
        class="mt-1 size-6 shrink-0 accent-brand focus-ring"
        [checked]="accepted()"
        (change)="accepted.set($any($event.target).checked)"
      />
      <span class="text-body-lg">{{ 'sign.consent' | t }}</span>
    </label>
    <a
      class="mt-3 flex min-h-11 w-fit items-center rounded-sm text-body-sm text-brand underline focus-ring"
      href="/firmar/terminos"
      target="_blank"
      rel="noopener"
    >
      {{ 'sign.consentTerms' | t }}
    </a>
    @if (error(); as e) {
      <p class="mt-3 rounded-md bg-danger-subtle p-3 text-body-sm text-danger" role="alert">
        {{ e.key | t: e.params }}
      </p>
    }
    <button
      stButton
      size="lg"
      class="mt-8 w-full sm:w-auto"
      [disabled]="!accepted()"
      [loading]="busy()"
      (click)="accept.emit()"
    >
      {{ 'sign.continue' | t }}
    </button>
  `,
})
export class ConsentStep {
  readonly busy = input(false);
  readonly error = input<Message | null>(null);
  readonly accept = output<void>();
  protected readonly accepted = signal(false);
}
