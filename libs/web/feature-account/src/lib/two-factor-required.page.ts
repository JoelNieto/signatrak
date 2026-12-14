import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MemberSession } from '@signatrak/web/data-access';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import { TwoFactorSection } from './two-factor-section';

/**
 * FR-02-022, AC-02-10: the organization requires two-step verification and
 * the member has not turned it on. This is the only screen they can reach.
 */
@Component({
  selector: 'st-two-factor-required-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, TranslatePipe, TwoFactorSection],
  template: `
    <div class="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
      <h1 class="text-heading-lg">{{ 'org.mfa.title' | t }}</h1>
      <p class="text-body" role="status" data-mfa-required>{{ 'org.mfa.required' | t }}</p>
      <st-two-factor-section />
      @if (member()?.twoFactorEnabled) {
        <div>
          <button stButton type="button" (click)="continue()">{{ 'org.mfa.continue' | t }}</button>
        </div>
      }
    </div>
  `,
})
export class TwoFactorRequiredPage {
  protected readonly member = inject(MemberSession).member;

  /** A full load, so every request now goes out with the second factor on. */
  protected continue(): void {
    location.assign('/');
  }
}
