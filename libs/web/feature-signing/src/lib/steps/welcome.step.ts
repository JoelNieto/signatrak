import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import type { Message } from '../signing-messages';

/**
 * Bienvenida (FR-04-002): who sent what and where the code will go. Nothing
 * about the documents is shown or fetched before verification (AC-04-01).
 */
@Component({
  selector: 'st-welcome-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, TranslatePipe],
  template: `
    <h1 class="text-heading-md outline-none" tabindex="-1" data-step-heading>{{ title() }}</h1>
    <p class="mt-3 text-body">
      {{
        'sign.welcome'
          | t: { remitente: senderName(), organizacion: organizationName(), titulo: title() }
      }}
    </p>
    <p class="mt-3 text-body text-ink-muted">
      {{ 'sign.welcomeCode' | t: { destino: destination() } }}
    </p>
    @if (error(); as e) {
      <p class="mt-4 rounded-md bg-danger-subtle p-3 text-body-sm text-danger" role="alert">
        {{ e.key | t: e.params }}
      </p>
    }
    <button
      stButton
      size="lg"
      class="mt-6 w-full sm:w-auto"
      [loading]="busy()"
      (click)="sendCode.emit()"
    >
      {{ 'sign.sendCode' | t }}
    </button>
  `,
})
export class WelcomeStep {
  readonly senderName = input.required<string>();
  readonly organizationName = input.required<string>();
  readonly title = input.required<string>();
  readonly destination = input.required<string>();
  readonly busy = input(false);
  readonly error = input<Message | null>(null);
  readonly sendCode = output<void>();
}
