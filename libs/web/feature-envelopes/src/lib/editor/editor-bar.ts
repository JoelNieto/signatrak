import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MessageKey } from '@signatrak/shared/i18n';
import {
  ButtonDirective,
  IconComponent,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  TranslatePipe,
} from '@signatrak/web/ui';

/** One step of an editor, as the step menu lists it. */
export interface EditorBarStep {
  id: string;
  label: MessageKey;
  /** What the step holds so far ("2 documentos"), shown beside it in the menu. */
  summary?: string | null;
}

/**
 * The editors' one bar (envelope and template): Cerrar, the name, then where you
 * are ("Paso 3 de 4 · Campos", a menu of every step), back and Continuar. It
 * replaces the shell's Cerrar bar, the row of step pills and the footer, so the
 * work keeps the height (FR-03-020, FR-05-020).
 */
@Component({
  selector: 'st-editor-bar',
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
  host: {
    class:
      'sticky top-0 z-20 -mx-4 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 sm:-mx-6 sm:gap-3 sm:px-3',
    // The bar slides in and out as the sidebar's frame gives way to the editor.
    style: 'view-transition-name: st-focus-bar',
    'data-editor-bar': '',
  },
  template: `
    <a
      [routerLink]="closeTo()"
      class="flex h-9 shrink-0 items-center gap-2 rounded-md px-2 text-label text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
      [attr.aria-label]="'shell.closeEditor' | t"
      data-close-editor
    >
      <st-icon name="x" />
      <span class="hidden sm:inline" aria-hidden="true">{{ 'shell.closeEditor' | t }}</span>
    </a>
    <span class="h-6 w-px shrink-0 bg-line" aria-hidden="true"></span>

    <!-- The name, edited in place; it saves when it loses focus or on Intro. -->
    <input
      class="h-10 min-w-24 max-w-96 shrink truncate [field-sizing:content] rounded-sm border border-transparent bg-transparent px-2 text-heading-md text-ink focus-ring hover:border-line-control focus:border-brand"
      [value]="name()"
      [attr.aria-label]="nameLabel() | t"
      [attr.maxlength]="maxLength()"
      (change)="rename.emit($any($event.target).value)"
      (keydown.enter)="$any($event.target).blur()"
      data-editor-name
    />
    <ng-content />

    <span class="flex-1"></span>

    <st-menu [label]="stepsLabel() | t" placement="below-end" panelClass="w-80">
      <button
        stMenuTrigger
        type="button"
        class="flex h-10 items-center gap-2.5 rounded-md border border-brand bg-brand-subtle px-3 text-label text-brand focus-ring"
        data-step-menu
      >
        <!-- How far along: one segment per step. -->
        <span class="hidden gap-0.5 md:flex" aria-hidden="true">
          @for (s of steps(); track s.id; let i = $index) {
            <span
              class="h-1 w-3.5 rounded-full"
              [class]="i <= index() ? 'bg-brand' : 'bg-line-control'"
            ></span>
          }
        </span>
        <span class="whitespace-nowrap">
          <span class="hidden lg:inline"
            >{{ 'editor.step' | t: { n: index() + 1, total: steps().length } }} ·
          </span>
          {{ currentStep().label | t }}
        </span>
        <st-icon name="chevron-down" [size]="16" />
      </button>
      @for (s of steps(); track s.id; let i = $index) {
        <a
          stMenuItem
          [routerLink]="[]"
          [queryParams]="{ paso: s.id }"
          [class]="i === index() ? 'bg-brand-subtle font-medium text-brand' : ''"
          [attr.aria-current]="i === index() ? 'step' : null"
          [attr.data-step]="s.id"
        >
          <span
            class="grid size-6 shrink-0 place-items-center rounded-full text-caption"
            [class]="
              i === index()
                ? 'bg-brand text-on-brand'
                : i < index()
                  ? 'text-success'
                  : 'border border-line text-ink-muted'
            "
            aria-hidden="true"
          >
            @if (i < index()) {
              <st-icon name="check" [size]="16" />
            } @else {
              {{ i + 1 }}
            }
          </span>
          <span class="flex-1">{{ s.label | t }}</span>
          @if (s.summary) {
            <span class="text-caption font-normal text-ink-muted">{{ s.summary }}</span>
          }
        </a>
      }
      @if (removeLabel(); as label) {
        <span class="my-1 h-px bg-line" aria-hidden="true"></span>
        <!-- FR-03-057: a draft is deleted from where it is edited. -->
        <button stMenuItem tone="danger" type="button" (click)="remove.emit()" data-delete-draft>
          <st-icon name="trash" />
          {{ label | t }}
        </button>
      }
    </st-menu>

    <button
      type="button"
      class="grid size-10 shrink-0 place-items-center rounded-md border border-line-control bg-surface text-ink focus-ring hover:bg-surface-raised disabled:opacity-40"
      [attr.aria-label]="'action.back' | t"
      [title]="'action.back' | t"
      [disabled]="index() === 0"
      (click)="go.emit(steps()[index() - 1].id)"
      data-step-back
    >
      <st-icon name="chevron-left" [size]="16" />
    </button>
    @if (index() < steps().length - 1) {
      <button
        stButton
        size="sm"
        type="button"
        (click)="go.emit(steps()[index() + 1].id)"
        data-step-next
      >
        {{ 'action.continue' | t }}
      </button>
    } @else if (finishLabel(); as label) {
      <button stButton size="sm" type="button" (click)="finish.emit()" data-step-finish>
        {{ label | t }}
      </button>
    }
  `,
})
export class EditorBar {
  /** Where Cerrar goes. */
  readonly closeTo = input.required<string>();
  readonly name = input.required<string>();
  readonly nameLabel = input.required<MessageKey>();
  readonly maxLength = input<number | null>(null);
  readonly steps = input.required<readonly EditorBarStep[]>();
  readonly current = input.required<string>();
  readonly stepsLabel = input.required<MessageKey>();
  /** The last step's main action, when it has one in the bar (the envelope's lives in Revisar). */
  readonly finishLabel = input<MessageKey | null>(null);
  /** Adds a destructive last item to the step menu (Eliminar borrador). */
  readonly removeLabel = input<MessageKey | null>(null);

  readonly rename = output<string>();
  readonly go = output<string>();
  readonly finish = output<void>();
  readonly remove = output<void>();

  protected readonly index = computed(() =>
    Math.max(
      0,
      this.steps().findIndex((s) => s.id === this.current()),
    ),
  );
  protected readonly currentStep = computed(() => this.steps()[this.index()]);
}
