import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MemberSession } from '@signatrak/web/data-access';
import { TranslatePipe } from '@signatrak/web/ui';
import { canManageMembers, type MemberRole } from '@signatrak/shared/domain';
import type { MessageKey } from '@signatrak/shared/i18n';

/** "Organización": Miembros for everyone; Configuración and Marca for the Owner and Admins. */
@Component({
  selector: 'st-organization-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, RouterOutlet, TranslatePipe],
  template: `
    <nav class="border-b border-line bg-surface" [attr.aria-label]="'shell.organization' | t">
      <div class="mx-auto flex max-w-5xl gap-1 px-4 sm:px-6">
        @for (link of links(); track link.path) {
          <a
            class="-mb-px border-b-2 border-transparent px-3 py-3 text-label focus-ring"
            [routerLink]="link.path"
            routerLinkActive="border-brand text-brand"
            ariaCurrentWhenActive="page"
          >
            {{ link.label | t }}
          </a>
        }
      </div>
    </nav>
    <router-outlet />
  `,
})
export class OrganizationLayout {
  private readonly session = inject(MemberSession);
  protected readonly links = computed(() => {
    const m = this.session.member();
    const role = m?.organizations.find((o) => o.id === m.activeOrganizationId)?.role;
    const all: { path: string; label: MessageKey }[] = [
      { path: 'miembros', label: 'org.nav.members' },
      { path: 'configuracion', label: 'org.nav.settings' },
      { path: 'marca', label: 'org.nav.brand' },
    ];
    return role && canManageMembers(role as MemberRole) ? all : all.slice(0, 1);
  });
}
