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
import {
  describeError,
  EnvelopeCommands,
  EnvelopeWorkspaceQueries,
  trackRecentEnvelope,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  StatusBadge,
  TranslatePipe,
} from '@signatrak/web/ui';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import { DocumentsStep } from './documents-step';
import { RecipientsStep } from './recipients-step';
import { FieldsStep } from './fields-step';
import { ReviewStep } from './review-step';
import { STEPS, type Step } from './workspace';
import { EditorBackend, EnvelopeEditorBackend } from './editor-backend';
import type { DroppedRolesState } from '../templates/template-model';

function droppedNotesFrom(state: DroppedRolesState | undefined): string[] {
  return (state?.droppedRoles ?? [])
    .filter((r) => r.fieldCount > 0)
    .map((r) =>
      r.fieldCount === 1
        ? translate('templates.use.droppedOne', { rol: r.name })
        : translate('templates.use.dropped', { n: r.fieldCount, rol: r.name }),
    );
}

const STEP_LABELS: Record<Step, MessageKey> = {
  documentos: 'stepper.documents',
  destinatarios: 'stepper.recipients',
  campos: 'stepper.fields',
  revisar: 'stepper.review',
};

/**
 * Nuevo sobre: Documentos → Destinatarios → Campos → Revisar y enviar (FRD-03).
 * Every change is saved to the draft as it happens; the stepper only navigates.
 */
@Component({
  selector: 'st-envelope-editor-page',
  providers: [{ provide: EditorBackend, useClass: EnvelopeEditorBackend }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ButtonDirective,
    DialogComponent,
    InputDirective,
    IconComponent,
    StatusBadge,
    TranslatePipe,
    DocumentsStep,
    RecipientsStep,
    FieldsStep,
    ReviewStep,
  ],
  template: `
    <div class="flex w-full flex-col gap-6 px-4 pt-8 sm:px-6">
      @if (workspace.isPending()) {
        <p class="text-ink-muted" role="status">{{ 'editor.loading' | t }}</p>
      } @else if (workspace.isError()) {
        <div role="alert" class="flex flex-col items-start gap-3">
          <p class="text-danger">{{ loadError() }}</p>
          <button stButton variant="secondary" type="button" (click)="workspace.refetch()">
            {{ 'action.retry' | t }}
          </button>
        </div>
      } @else if (envelope(); as env) {
        @if (env.status !== 'draft') {
          <div class="flex flex-col items-start gap-3" role="status">
            <p>{{ 'editor.notDraft' | t }}</p>
            <a stButton variant="secondary" [routerLink]="['/sobres', env.id]">
              {{ 'editor.viewEnvelope' | t }}
            </a>
          </div>
        } @else {
          <header class="flex flex-col gap-4 border-b border-line pb-4">
            <div class="flex flex-wrap items-end justify-between gap-3">
              <label class="flex max-w-2xl flex-1 flex-col gap-1">
                <span class="text-label">{{ 'editor.titleLabel' | t }}</span>
                <span class="flex items-center gap-3">
                  <input
                    stInput
                    class="text-heading-md"
                    [value]="env.title"
                    (change)="saveTitle($event)"
                    maxlength="200"
                  />
                  <st-status-badge [status]="env.status" />
                </span>
              </label>
              <!-- FR-03-057: a draft can be deleted, with its files, from where it is edited. -->
              <button
                stButton
                variant="quiet"
                type="button"
                class="text-danger"
                data-delete-draft
                (click)="confirmDelete.set(true)"
              >
                <st-icon name="trash" />
                {{ 'action.deleteDraft' | t }}
              </button>
            </div>
            <nav [attr.aria-label]="'editor.steps' | t">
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
                      <!-- Steps before the current one show a check, as in the design. -->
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
            <!-- FR-05-033: fields removed because a template role was left empty. -->
            @for (note of droppedNotes; track note) {
              <p
                class="rounded-md border border-warning bg-warning-subtle px-4 py-3 text-body-sm"
                role="status"
              >
                {{ note }}
              </p>
            }
          </header>

          <!-- The shell owns <main>; a new step slides in from the side it comes from. -->
          <div [attr.data-step-direction]="direction()">
            @switch (current()) {
              @case ('documentos') {
                <st-documents-step data-step-panel class="block" [envelope]="env" />
              }
              @case ('destinatarios') {
                <st-recipients-step data-step-panel class="block" [envelope]="env" />
              }
              @case ('campos') {
                <st-fields-step
                  data-step-panel
                  class="block"
                  [envelope]="env"
                  [canEditSigners]="true"
                  (editSigners)="signersOpen.set(true)"
                />
              }
              @case ('revisar') {
                <st-review-step
                  data-step-panel
                  class="block"
                  [envelope]="env"
                  (goTo)="go($event)"
                />
              }
            }
          </div>

          <!-- Sticky, so Atrás and Continuar stay in reach on long pages. -->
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
              <span></span>
            }
          </footer>

          <!--
            Destinatarios stays step 2; from Campos the same list opens here, so a signer can be
            added or corrected without leaving the page (FR-03-010..015).
          -->
          <st-dialog
            size="wide"
            [open]="signersOpen()"
            [heading]="'stepper.recipients' | t"
            (closed)="signersOpen.set(false)"
          >
            @if (signersOpen()) {
              <st-recipients-step [envelope]="env" data-signers-dialog />
            }
            <div class="flex justify-end">
              <button stButton type="button" (click)="signersOpen.set(false)">
                {{ 'action.done' | t }}
              </button>
            </div>
          </st-dialog>

          <st-dialog
            [open]="confirmDelete()"
            [heading]="'action.deleteDraft' | t"
            (closed)="confirmDelete.set(false)"
          >
            <p>{{ 'detail.deleteConfirm' | t }}</p>
            @if (deleteError()) {
              <p class="text-body-sm text-danger" role="alert">{{ deleteError() }}</p>
            }
            <div class="flex justify-end gap-2">
              <button stButton variant="secondary" type="button" (click)="confirmDelete.set(false)">
                {{ 'action.cancel' | t }}
              </button>
              <button
                stButton
                variant="danger"
                type="button"
                [loading]="deleting()"
                (click)="deleteDraft()"
              >
                {{ 'action.deleteDraft' | t }}
              </button>
            </div>
          </st-dialog>
        }
      }
    </div>
  `,
})
export class EnvelopeEditorPage {
  /** Route params, bound by the router (withComponentInputBinding). */
  readonly id = input.required<string>();
  readonly paso = input<string | undefined>();

  protected readonly steps = STEPS;
  protected readonly labels = STEP_LABELS;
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
  protected readonly confirmDelete = signal(false);
  /** The recipients editor, opened from the Campos step. */
  protected readonly signersOpen = signal(false);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  private readonly router = inject(Router);
  protected readonly droppedNotes = droppedNotesFrom(
    this.router.getCurrentNavigation()?.extras.state as DroppedRolesState | undefined,
  );
  private readonly queries = inject(EnvelopeWorkspaceQueries);
  private readonly commands = inject(EnvelopeCommands);

  protected readonly workspace = injectQuery(() => this.queries.workspace(this.id()));
  protected readonly envelope = computed(() => this.workspace.data()?.envelope);
  constructor() {
    // The command palette offers the last envelopes opened.
    trackRecentEnvelope(this.envelope);
  }

  protected readonly loadError = computed(() => {
    const m = describeError(this.workspace.error());
    return translate(m.key, m.params);
  });

  protected go(step: Step): void {
    void this.router.navigate([], { queryParams: { paso: step } });
  }

  /** FR-03-057 */
  protected async deleteDraft(): Promise<void> {
    this.deleting.set(true);
    try {
      await this.commands.deleteDraft(this.id());
      this.confirmDelete.set(false);
      await this.router.navigate(['/']);
    } catch (error) {
      const m = describeError(error);
      this.deleteError.set(translate(m.key, m.params));
    } finally {
      this.deleting.set(false);
    }
  }

  protected async saveTitle(event: Event): Promise<void> {
    const title = (event.target as HTMLInputElement).value;
    try {
      await this.commands.update(this.id(), { title });
      this.saveError.set(null);
    } catch (error) {
      const m = describeError(error);
      this.saveError.set(translate(m.key, m.params));
    }
  }
}
