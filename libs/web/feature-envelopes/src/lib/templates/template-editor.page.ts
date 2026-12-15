import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query';
import { describeError, TemplateCommands, TemplateQueries } from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS } from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import { DocumentsStep } from '../editor/documents-step';
import { FieldsStep } from '../editor/fields-step';
import { EditorBackend, TemplateEditorBackend } from '../editor/editor-backend';
import { RolesStep } from './roles-step';
import { TemplateSettingsStep } from './template-settings-step';
import { editorModelOf } from './template-model';

const STEPS = ['documentos', 'roles', 'campos', 'ajustes'] as const;
type Step = (typeof STEPS)[number];

const STEP_LABELS: Record<Step, MessageKey> = {
  documentos: 'stepper.documents',
  roles: 'stepper.roles',
  campos: 'stepper.fields',
  ajustes: 'stepper.settings',
};

/**
 * Template editor (FR-05-020): the envelope editor's steps with roles in place
 * of recipients, and "Guardar" in place of "Enviar". Changes save as they happen.
 */
@Component({
  selector: 'st-template-editor-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: EditorBackend, useClass: TemplateEditorBackend }],
  imports: [
    RouterLink,
    ButtonDirective,
    DialogComponent,
    InputDirective,
    IconComponent,
    TranslatePipe,
    DocumentsStep,
    RolesStep,
    FieldsStep,
    TemplateSettingsStep,
  ],
  template: `
    <div class="flex w-full flex-col gap-6 px-4 pt-8 sm:px-6">
      @if (detail.isPending()) {
        <p class="text-ink-muted" role="status">{{ 'templates.editor.loading' | t }}</p>
      } @else if (detail.isError()) {
        <div role="alert" class="flex flex-col items-start gap-3">
          <p class="text-danger">{{ loadError() }}</p>
          <a stButton variant="secondary" routerLink="/plantillas">{{ 'templates.title' | t }}</a>
        </div>
      } @else if (template(); as t) {
        @if (!t.canEdit) {
          <div class="flex flex-col items-start gap-3" role="status">
            <p>{{ 'templates.editor.readOnly' | t }}</p>
            <a stButton variant="secondary" routerLink="/plantillas">{{ 'templates.title' | t }}</a>
          </div>
        } @else {
          <header class="flex flex-col gap-4 border-b border-line pb-4">
            <label class="flex max-w-2xl flex-col gap-1">
              <span class="text-label">{{ 'templates.editor.name' | t }}</span>
              <span class="flex flex-wrap items-center gap-3">
                <input
                  stInput
                  class="text-heading-md"
                  [value]="t.name"
                  [attr.maxlength]="maxName"
                  (change)="saveName($event)"
                />
                @if (t.gaps.length > 0) {
                  <span
                    class="rounded-pill bg-warning-subtle px-2 py-0.5 text-caption text-warning"
                    [title]="'templates.incomplete' | t"
                  >
                    {{ 'templates.badge.incomplete' | t }}
                  </span>
                }
              </span>
            </label>
            <nav [attr.aria-label]="'templates.editor.steps' | t">
              <ol class="flex flex-wrap gap-2">
                @for (s of steps; track s; let i = $index) {
                  <li>
                    <a
                      class="flex h-9 items-center gap-2 rounded-pill border px-3 text-label focus-ring"
                      [class]="
                        s === current()
                          ? 'border-brand bg-brand-subtle text-brand'
                          : 'border-line text-ink-muted hover:bg-surface-raised'
                      "
                      [routerLink]="[]"
                      [queryParams]="{ paso: s }"
                      [attr.aria-current]="s === current() ? 'step' : null"
                    >
                      @if (i < index()) {
                        <st-icon name="check" [size]="16" class="text-success" />
                      }
                      <span aria-hidden="true">{{ i + 1 }}</span>
                      {{ labels[s] | t }}
                    </a>
                  </li>
                }
              </ol>
            </nav>
            @if (saveError()) {
              <p class="text-body-sm text-danger" role="alert">{{ saveError() }}</p>
            }
          </header>

          <!-- The shell owns <main>; a new step slides in from the side it comes from. -->
          <div [attr.data-step-direction]="direction()">
            @switch (current()) {
              @case ('documentos') {
                <st-documents-step data-step-panel class="block" [envelope]="model()!" />
              }
              @case ('roles') {
                <st-roles-step data-step-panel class="block" [template]="t" />
              }
              @case ('campos') {
                <st-fields-step
                  data-step-panel
                  class="block"
                  [envelope]="model()!"
                  savedLabel="templates.editor.saved"
                  [canEditSigners]="true"
                  addSignersLabel="fields.addRoles"
                  (editSigners)="rolesOpen.set(true)"
                />
              }
              @case ('ajustes') {
                <st-template-settings-step
                  data-step-panel
                  class="block"
                  [template]="t"
                  (done)="finish()"
                />
              }
            }
          </div>

          <!-- Roles stays step 2; from Campos the same table opens here (FR-05-010..013). -->
          <st-dialog
            size="wide"
            [open]="rolesOpen()"
            [heading]="'stepper.roles' | t"
            (closed)="rolesOpen.set(false)"
          >
            @if (rolesOpen()) {
              <st-roles-step [template]="t" data-roles-dialog />
            }
            <div class="flex justify-end">
              <button stButton type="button" (click)="rolesOpen.set(false)">
                {{ 'action.done' | t }}
              </button>
            </div>
          </st-dialog>

          <footer
            class="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-4 sm:-mx-6 sm:px-6"
          >
            <button
              stButton
              variant="secondary"
              type="button"
              [disabled]="index() === 0"
              (click)="go(steps[index() - 1])"
            >
              {{ 'action.back' | t }}
            </button>
            <span class="text-body-sm text-ink-muted">
              {{ 'editor.step' | t: { n: index() + 1, total: steps.length } }}
            </span>
            @if (index() < steps.length - 1) {
              <button stButton type="button" (click)="go(steps[index() + 1])">
                {{ 'action.continue' | t }}
              </button>
            } @else {
              <button stButton type="button" (click)="finish()">
                {{ 'templates.editor.done' | t }}
              </button>
            }
          </footer>
        }
      }
    </div>
  `,
})
export class TemplateEditorPage {
  /** Route params, bound by the router (withComponentInputBinding). */
  readonly id = input.required<string>();
  readonly paso = input<string | undefined>();

  protected readonly steps = STEPS;
  protected readonly labels = STEP_LABELS;
  protected readonly maxName = LIMITS.maxTemplateNameLength;
  protected readonly current = computed<Step>(() =>
    (STEPS as readonly string[]).includes(this.paso() ?? '') ? (this.paso() as Step) : 'documentos',
  );
  protected readonly index = computed(() => STEPS.indexOf(this.current()));
  /** Atrás (or an earlier step) slides in from the left. */
  protected readonly direction = linkedSignal<number, 'forward' | 'back'>({
    source: this.index,
    computation: (i, previous) => (previous && i < previous.source ? 'back' : 'forward'),
  });
  protected readonly saveError = signal<string | null>(null);
  /** The roles editor, opened from the Campos step. */
  protected readonly rolesOpen = signal(false);

  private readonly router = inject(Router);
  private readonly queries = inject(TemplateQueries);
  private readonly commands = inject(TemplateCommands);

  protected readonly detail = injectQuery(() => this.queries.detail(this.id()));
  protected readonly template = computed(() => this.detail.data()?.template);
  protected readonly model = computed(() => {
    const t = this.template();
    return t ? editorModelOf(t) : undefined;
  });
  protected readonly loadError = computed(() => {
    const m = describeError(this.detail.error());
    return translate(m.key, m.params);
  });

  protected go(step: Step): void {
    void this.router.navigate([], { queryParams: { paso: step } });
  }

  protected finish(): void {
    void this.router.navigate(['/plantillas']);
  }

  protected async saveName(event: Event): Promise<void> {
    const name = (event.target as HTMLInputElement).value;
    try {
      await this.commands.update(this.id(), { name });
      this.saveError.set(null);
    } catch (error) {
      const m = describeError(error);
      this.saveError.set(translate(m.key, m.params));
    }
  }
}
