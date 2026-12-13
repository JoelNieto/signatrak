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
    <h1 class="text-heading-md outline-none" tabindex="-1" data-step-heading>
      {{ 'sign.consentTitle' | t }}
    </h1>
    <p class="mt-3 text-body text-ink-muted">{{ 'sign.consentIntro' | t }}</p>
    <label class="mt-5 flex cursor-pointer items-start gap-3 rounded-md border border-line p-4">
      <input
        type="checkbox"
        class="mt-0.5 size-6 shrink-0 accent-brand focus-ring"
        [checked]="accepted()"
        (change)="accepted.set($any($event.target).checked)"
      />
      <span class="text-body">{{ 'sign.consent' | t }}</span>
    </label>
    <a
      class="mt-3 inline-flex min-h-11 items-center text-body-sm text-brand underline focus-ring rounded-sm"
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
      class="mt-6 w-full sm:w-auto"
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
