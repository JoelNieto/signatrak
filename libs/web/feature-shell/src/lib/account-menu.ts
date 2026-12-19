import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MemberSession } from '@signatrak/web/data-access';
import {
  IconComponent,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  TranslatePipe,
} from '@signatrak/web/ui';
import { initials } from './active-organization';

/**
 * The member's own menu at the foot of the sidebar (or the phone's top bar):
 * Mi perfil, security, notification preferences and Cerrar sesión (FR-01-015).
 */
@Component({
  selector: 'st-account-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    IconComponent,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    RouterLink,
    TranslatePipe,
  ],
  template: `
    @if (member(); as m) {
      <st-menu
        [label]="'shell.accountMenu' | t"
        [placement]="
          variant() === 'bar' ? 'below-end' : variant() === 'compact' ? 'side-above' : 'above-start'
        "
        [panelClass]="variant() === 'full' ? 'w-full' : 'w-60'"
      >
        <button
          stMenuTrigger
          type="button"
          class="flex items-center gap-3 rounded-md text-left focus-ring hover:bg-surface-sunken"
          [class]="variant() === 'full' ? 'h-14 w-full px-2' : 'size-10 justify-center'"
          [attr.aria-label]="
            variant() === 'full' ? null : ('shell.accountMenu' | t) + ': ' + m.name
          "
          [title]="variant() === 'full' ? '' : m.name"
          data-account-menu
        >
          <span
            class="grid size-8 shrink-0 place-items-center rounded-full bg-surface-sunken text-caption text-ink"
            aria-hidden="true"
            >{{ avatar() }}</span
          >
          @if (variant() === 'full') {
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate text-label" data-member-name>{{ m.name }}</span>
              <span class="truncate text-caption text-ink-muted">{{ m.email }}</span>
            </span>
            <st-icon name="chevrons-up-down" class="text-ink-muted" />
          }
        </button>
        @if (variant() !== 'full') {
          <p class="truncate px-3 pt-2 text-label" data-member-name>{{ m.name }}</p>
          <p class="truncate px-3 pb-1 text-caption text-ink-muted">{{ m.email }}</p>
          <hr class="my-1 border-line" />
        }
        <a stMenuItem routerLink="/perfil">
          <st-icon name="user" />
          {{ 'shell.profile' | t }}
        </a>
        <a stMenuItem routerLink="/perfil" fragment="seguridad">
          <st-icon name="lock" />
          {{ 'shell.security' | t }}
        </a>
        <a stMenuItem routerLink="/perfil" fragment="avisos">
          <st-icon name="bell" />
          {{ 'shell.notificationPrefs' | t }}
        </a>
        <!-- FR-08-073: the public API guides and reference. -->
        <a stMenuItem routerLink="/docs" data-api-docs>
          <st-icon name="code" />
          {{ 'shell.apiDocs' | t }}
        </a>
        <hr class="my-1 border-line" />
        <button
          stMenuItem
          type="button"
          [disabled]="signingOut()"
          (click)="signOut()"
          data-sign-out
        >
          <st-icon name="log-out" />
          {{ 'auth.signOut' | t }}
        </button>
      </st-menu>
    }
  `,
})
export class AccountMenu {
  readonly variant = input<'full' | 'compact' | 'bar'>('full');

  private readonly session = inject(MemberSession);
  private readonly router = inject(Router);

  protected readonly member = this.session.member;
  protected readonly avatar = computed(() => initials(this.member()?.name ?? ''));
  protected readonly signingOut = signal(false);

  /** FR-01-015. */
  protected async signOut(): Promise<void> {
    this.signingOut.set(true);
    await this.session.signOut();
    this.signingOut.set(false);
    await this.router.navigateByUrl('/iniciar-sesion');
  }
}
