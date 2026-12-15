import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@signatrak/web/ui';
import type { MessageKey } from '@signatrak/shared/i18n';

/** The five steps of the ceremony (FRD-04 "Functional requirements"). */
export const CEREMONY_STEPS = ['verify', 'consent', 'review', 'sign', 'done'] as const;
export type CeremonyStep = (typeof CEREMONY_STEPS)[number];

/** "Paso 2 de 5: Aceptar". The page draws the matching progress line on the header's edge. */
@Component({
  selector: 'st-step-indicator',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    <p class="text-body-sm text-ink-muted">
      {{ 'sign.stepOf' | t: { actual: index() + 1, total: steps.length, nombre: (nameKey() | t) } }}
    </p>
  `,
})
export class StepIndicator {
  readonly step = input.required<CeremonyStep>();
  protected readonly steps = CEREMONY_STEPS;
  protected readonly index = computed(() => CEREMONY_STEPS.indexOf(this.step()));
  protected readonly nameKey = computed(() => `sign.step.${this.step()}` as MessageKey);
}
