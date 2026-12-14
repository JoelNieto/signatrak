import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';
import { AuthApi } from './auth-api';
import { AuthLayout } from './auth-layout';

/** FR-01-042: signed in, but no longer a member of any organization. */
@Component({
  selector: 'st-no-organization-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AuthLayout, ButtonDirective, TranslatePipe],
  template: `
    <st-auth-layout heading="auth.noOrganization.title">
      <p class="mt-3 text-body">{{ 'auth.noOrganization' | t }}</p>
      <button
        stButton
        variant="secondary"
        type="button"
        class="mt-6"
        [loading]="busy()"
        (click)="signOut()"
      >
        {{ 'auth.signOut' | t }}
      </button>
    </st-auth-layout>
  `,
})
export class NoOrganizationPage {
  private readonly api = inject(AuthApi);
  private readonly router = inject(Router);
  protected readonly busy = signal(false);

  protected async signOut(): Promise<void> {
    this.busy.set(true);
    await this.api.signOut();
    this.busy.set(false);
    await this.router.navigateByUrl('/iniciar-sesion');
  }
}
