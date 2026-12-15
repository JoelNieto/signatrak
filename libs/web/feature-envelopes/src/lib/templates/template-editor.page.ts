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
import { ButtonDirective, DialogComponent, TranslatePipe } from '@signatrak/web/ui';
import { LIMITS } from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import { DocumentsStep } from '../editor/documents-step';
import { FieldsStep } from '../editor/fields-step';
import { EditorBackend, TemplateEditorBackend } from '../editor/editor-backend';
import { EditorBar, type EditorBarStep } from '../editor/editor-bar';
import { countLabel } from '../editor/step-summary';
import { SignerPreview, type PreviewField } from '../editor/signer-preview';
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
    TranslatePipe,
    DocumentsStep,
    RolesStep,
    FieldsStep,
    TemplateSettingsStep,
    EditorBar,
    SignerPreview,
  ],
  template: `
    <div class="flex w-full flex-col gap-6 px-4 pb-6 sm:px-6">
      @if (detail.isPending()) {
        <p class="pt-8 text-ink-muted" role="status">{{ 'templates.editor.loading' | t }}</p>
      } @else if (detail.isError()) {
        <div role="alert" class="flex flex-col items-start gap-3 pt-8">
          <p class="text-danger">{{ loadError() }}</p>
          <a stButton variant="secondary" routerLink="/plantillas">{{ 'templates.title' | t }}</a>
        </div>
      } @else if (template(); as t) {
        @if (!t.canEdit) {
          <div class="flex flex-col items-start gap-3 pt-8" role="status">
            <p>{{ 'templates.editor.readOnly' | t }}</p>
            <a stButton variant="secondary" routerLink="/plantillas">{{ 'templates.title' | t }}</a>
          </div>
        } @else {
          <st-editor-bar
            closeTo="/plantillas"
            [name]="t.name"
            nameLabel="templates.editor.name"
            [maxLength]="maxName"
            [steps]="stepItems()"
            [current]="current()"
            stepsLabel="templates.editor.steps"
            finishLabel="action.done"
            (rename)="saveName($event)"
            (go)="go($any($event))"
            (finish)="finish()"
          >
            @if (t.gaps.length > 0) {
              <span
                class="hidden shrink-0 rounded-pill bg-warning-subtle px-2 py-0.5 text-caption text-warning sm:inline"
                [title]="'templates.incomplete' | t"
              >
                {{ 'templates.badge.incomplete' | t }}
              </span>
            }
          </st-editor-bar>
          @if (saveError()) {
            <p class="text-body-sm text-danger" role="alert">{{ saveError() }}</p>
          }

          <!-- The shell owns <main>; a new step slides in from the side it comes from. -->
          <div [attr.data-step-direction]="direction()">
            @switch (current()) {
              @case ('documentos') {
                <st-documents-step
                  data-step-panel
                  class="block"
                  [envelope]="model()!"
                  (openPage)="openPage($event)"
                />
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
                  [openAt]="openAt()"
                  addSignersLabel="fields.addRoles"
                  (editSigners)="rolesOpen.set(true)"
                  [canPreview]="true"
                  (preview)="preview.set($event)"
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
          <!-- Vista previa: the pages as each role's signer will see them. -->
          <st-dialog
            size="wide"
            [open]="!!preview()"
            [heading]="'preview.title' | t"
            (closed)="preview.set(null)"
          >
            @if (preview(); as p) {
              <st-signer-preview
                [envelope]="model()!"
                [fields]="p.fields"
                [initialSigner]="p.signerId"
              />
            }
            <div class="flex justify-end">
              <button stButton type="button" (click)="preview.set(null)">
                {{ 'action.done' | t }}
              </button>
            </div>
          </st-dialog>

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
        }
      }
    </div>
  `,
})
export class TemplateEditorPage {
  /** Route params, bound by the router (withComponentInputBinding). */
  readonly id = input.required<string>();
  readonly paso = input<string | undefined>();
  /** A link into Campos from a page thumbnail in Documentos. */
  readonly documento = input<string | undefined>();
  readonly pagina = input<string | undefined>();
  protected readonly openAt = computed(() => {
    const documentId = this.documento();
    const page = Number(this.pagina());
    return documentId && page >= 1 ? { documentId, page } : null;
  });

  protected readonly steps = STEPS;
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
  /** The signer preview, open with whose eyes and which fields. */
  protected readonly preview = signal<{
    signerId: string | null;
    fields: readonly PreviewField[];
  } | null>(null);

  private readonly router = inject(Router);
  private readonly queries = inject(TemplateQueries);
  private readonly commands = inject(TemplateCommands);

  protected readonly detail = injectQuery(() => this.queries.detail(this.id()));
  protected readonly template = computed(() => this.detail.data()?.template);
  protected readonly model = computed(() => {
    const t = this.template();
    return t ? editorModelOf(t) : undefined;
  });
  /** The step menu: each step with what it holds so far. */
  protected readonly stepItems = computed<EditorBarStep[]>(() => {
    const m = this.model();
    const summary: Record<Step, string | null> = {
      documentos: m ? countLabel(m.documents.length, 'editor.summary.documents') : null,
      roles: m ? countLabel(m.recipients.length, 'editor.summary.roles') : null,
      campos: m ? countLabel(m.fields.length, 'editor.summary.fields') : null,
      ajustes: null,
    };
    return STEPS.map((id) => ({ id, label: STEP_LABELS[id], summary: summary[id] }));
  });
  protected readonly loadError = computed(() => {
    const m = describeError(this.detail.error());
    return translate(m.key, m.params);
  });

  protected openPage(at: { documentId: string; page: number }): void {
    void this.router.navigate([], {
      queryParams: { paso: 'campos', documento: at.documentId, pagina: at.page },
    });
  }

  /** Changing step drops any link into Campos. */
  protected go(step: Step): void {
    void this.router.navigate([], { queryParams: { paso: step } });
  }

  protected finish(): void {
    void this.router.navigate(['/plantillas']);
  }

  protected async saveName(name: string): Promise<void> {
    try {
      await this.commands.update(this.id(), { name });
      this.saveError.set(null);
    } catch (error) {
      const m = describeError(error);
      this.saveError.set(translate(m.key, m.params));
    }
  }
}
