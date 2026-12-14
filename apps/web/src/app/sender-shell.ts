import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { MemberSession } from '@signatrak/web/data-access';
import { ButtonDirective, TranslatePipe } from '@signatrak/web/ui';

/** App bar for members (tú). The signer ceremony has its own layout. */
@Component({
  selector: 'st-sender-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, RouterLink, RouterOutlet, TranslatePipe],
  template: `
    <header class="border-b border-line bg-surface">
      <div class="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <!-- Final artwork only (design system: never retype the wordmark). See public/logos/README.md. -->
        <a routerLink="/" class="focus-ring rounded-sm">
          <img
            src="/logos/signatrak-horizontal-color.svg"
            alt="SignaTrak"
            height="28"
            class="h-7 w-auto dark:hidden"
          />
          <img
            src="/logos/signatrak-horizontal-on-dark.svg"
            alt="SignaTrak"
            height="28"
            class="hidden h-7 w-auto dark:block"
          />
        </a>
        @if (member(); as m) {
          <div class="ml-auto flex items-center gap-3">
            <div class="hidden text-right sm:block">
              <p class="text-label" data-member-name>{{ m.name }}</p>
              @if (organizationName(); as org) {
                <p class="text-caption text-ink-muted">{{ org }}</p>
              }
            </div>
            <button
              stButton
              variant="secondary"
              size="sm"
              type="button"
              [loading]="signingOut()"
              (click)="signOut()"
            >
              {{ 'auth.signOut' | t }}
            </button>
          </div>
        }
      </div>
    </header>
    <main>
      <router-outlet />
    </main>
  `,
})
export class SenderShell {
  private readonly session = inject(MemberSession);
  private readonly router = inject(Router);

  protected readonly member = this.session.member;
  protected readonly signingOut = signal(false);
  protected readonly organizationName = computed(() => {
    const m = this.member();
    return m?.organizations.find((o) => o.id === m.activeOrganizationId)?.name ?? null;
  });

  /** FR-01-015. */
  protected async signOut(): Promise<void> {
    this.signingOut.set(true);
    await this.session.signOut();
    this.signingOut.set(false);
    await this.router.navigateByUrl('/iniciar-sesion');
  }
}
