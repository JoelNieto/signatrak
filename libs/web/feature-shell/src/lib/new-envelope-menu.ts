import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { translate } from '@signatrak/shared/i18n';
import { describeError, EnvelopeCommands } from '@signatrak/web/data-access';
import {
  ButtonDirective,
  IconComponent,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  TranslatePipe,
} from '@signatrak/web/ui';

/**
 * "Nuevo sobre" at the top of the sidebar: the button starts an untitled draft
 * in the editor (FR-03-001); its menu also offers a template (FR-05-034).
 */
@Component({
  selector: 'st-new-envelope-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    IconComponent,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    RouterLink,
    TranslatePipe,
  ],
  template: `
    <st-menu
      [label]="'shell.newEnvelope.menu' | t"
      [placement]="compact() ? 'side' : 'below-start'"
      panelClass="w-full min-w-56"
    >
      @if (compact()) {
        <button
          stMenuTrigger
          stButton
          type="button"
          class="size-10 px-0!"
          [loading]="creating()"
          [attr.aria-label]="'envelopes.new' | t"
          [title]="'envelopes.new' | t"
          data-new-envelope
        >
          <st-icon name="plus" />
        </button>
      } @else {
        <div stMenuAnchor class="flex">
          <button
            stButton
            type="button"
            class="flex-1 rounded-r-none!"
            [loading]="creating()"
            (click)="upload()"
            data-new-envelope
          >
            <st-icon name="plus" />
            {{ 'envelopes.new' | t }}
          </button>
          <button
            stMenuTrigger
            stButton
            type="button"
            class="rounded-l-none! border-l border-on-brand/30 px-2!"
            [attr.aria-label]="'shell.newEnvelope.menu' | t"
          >
            <st-icon name="chevron-down" />
          </button>
        </div>
      }
      <button stMenuItem type="button" (click)="upload()">
        <st-icon name="upload" />
        {{ 'shell.newEnvelope.upload' | t }}
      </button>
      <a stMenuItem routerLink="/plantillas" [queryParams]="{ elegir: 1 }">
        <st-icon name="layout" />
        {{ 'templates.newEnvelope.fromTemplate' | t }}
      </a>
    </st-menu>
    @if (error(); as e) {
      <p class="mt-2 text-caption text-danger" role="alert">{{ e }}</p>
    }
  `,
})
export class NewEnvelopeMenu {
  readonly compact = input(false);

  private readonly commands = inject(EnvelopeCommands);
  private readonly router = inject(Router);

  protected readonly creating = signal(false);
  protected readonly error = signal<string | null>(null);

  /** FR-03-001: a new envelope starts as an untitled draft in the editor. */
  protected async upload(): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    this.error.set(null);
    try {
      const id = await this.commands.createDraft();
      await this.router.navigate(['/sobres', id, 'editar']);
    } catch (e) {
      const m = describeError(e);
      this.error.set(translate(m.key, m.params));
    } finally {
      this.creating.set(false);
    }
  }
}
