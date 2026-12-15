import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';
import type { Message } from '../signing-messages';

/** Enlace no disponible (FR-04-003): why the link no longer works, without document content. */
@Component({
  selector: 'st-unavailable-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <h1 class="text-heading-lg outline-none" tabindex="-1" data-step-heading>
      {{ 'sign.link.title' | t }}
    </h1>
    <p class="mt-4 text-body-lg">{{ message().key | t: message().params }}</p>
    <ng-content />
  `,
})
export class UnavailableView {
  readonly message = input.required<Message>();
}
