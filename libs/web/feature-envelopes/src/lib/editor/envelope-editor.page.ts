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
  StatusBadge,
  ToastService,
  TranslatePipe,
} from '@signatrak/web/ui';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import { DocumentsStep } from './documents-step';
import { RecipientsStep } from './recipients-step';
import { FieldsStep } from './fields-step';
import { ReviewStep, type ReviewLink } from './review-step';
import { SenderValuesStep } from './sender-values-step';
import { EditorBar, type EditorBarStep } from './editor-bar';
import { SignerPreview, type PreviewField } from './signer-preview';
import { countLabel } from './step-summary';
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

/** "3 datos": one per key, however many placements it has (FR-05-052). */
function senderCount(env: { senderFields: readonly { key: string }[] }): string {
  const n = new Set(env.senderFields.map((f) => f.key)).size;
  return n === 1 ? translate('fields.sender.countOne') : translate('fields.sender.count', { n });
}

const STEP_LABELS: Record<Step, MessageKey> = {
  documentos: 'stepper.documents',
  destinatarios: 'stepper.recipients',
  campos: 'stepper.fields',
  datos: 'templates.senderFields.title',
  revisar: 'stepper.review',
};

/**
 * Nuevo sobre: Documentos → Destinatarios → Campos → Revisar y enviar (FRD-03), with
 * "Datos del sobre" before Revisar when the draft has sender fields (FR-05-060).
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
    StatusBadge,
    TranslatePipe,
    DocumentsStep,
    RecipientsStep,
    FieldsStep,
    ReviewStep,
    SenderValuesStep,
    EditorBar,
    SignerPreview,
  ],
  template: `
    <div class="flex w-full flex-col gap-6 px-4 pb-6 sm:px-6">
      @if (workspace.isPending()) {
        <p class="pt-8 text-ink-muted" role="status">{{ 'editor.loading' | t }}</p>
      } @else if (workspace.isError()) {
        <div role="alert" class="flex flex-col items-start gap-3 pt-8">
          <p class="text-danger">{{ loadError() }}</p>
          <button stButton variant="secondary" type="button" (click)="workspace.refetch()">
            {{ 'action.retry' | t }}
          </button>
        </div>
      } @else if (envelope(); as env) {
        @if (env.status !== 'draft') {
          <div class="flex flex-col items-start gap-3 pt-8" role="status">
            <p>{{ 'editor.notDraft' | t }}</p>
            <a stButton variant="secondary" [routerLink]="['/sobres', env.id]">
              {{ 'editor.viewEnvelope' | t }}
            </a>
          </div>
        } @else {
          <st-editor-bar
            closeTo="/"
            [name]="env.title"
            nameLabel="editor.titleLabel"
            [maxLength]="200"
            [steps]="stepItems()"
            [current]="current()"
            stepsLabel="editor.steps"
            removeLabel="action.deleteDraft"
            (rename)="saveTitle($event)"
            (go)="go($any($event))"
            (remove)="confirmDelete.set(true)"
          >
            <st-status-badge class="hidden shrink-0 sm:block" [status]="env.status" />
          </st-editor-bar>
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

          <!-- The shell owns <main>; a new step slides in from the side it comes from. -->
          <div [attr.data-step-direction]="direction()">
            @switch (current()) {
              @case ('documentos') {
                <st-documents-step
                  data-step-panel
                  class="block"
                  [envelope]="env"
                  (openPage)="
                    go('campos', { documento: $event.documentId, pagina: '' + $event.page })
                  "
                />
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
                  [openAt]="openAt()"
                  [openFor]="firmante() ?? null"
                  [canPreview]="true"
                  (preview)="preview.set($event)"
                  (editSigners)="signersOpen.set(true)"
                />
              }
              @case ('datos') {
                <st-sender-values-step
                  data-step-panel
                  class="block"
                  [envelope]="env"
                  [focusKey]="dato() ?? null"
                />
              }
              @case ('revisar') {
                <st-review-step
                  data-step-panel
                  class="block"
                  [envelope]="env"
                  (goTo)="go($event.step, $event)"
                  (previewAs)="preview.set({ signerId: $event, fields: env.fields })"
                />
              }
            }
          </div>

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

          <!-- Vista previa como firmante, from Campos (its fields as they stand) or Revisar. -->
          <st-dialog
            size="wide"
            [open]="!!preview()"
            [heading]="'preview.title' | t"
            (closed)="preview.set(null)"
          >
            @if (preview(); as p) {
              <st-signer-preview
                [envelope]="env"
                [fields]="p.fields"
                [initialSigner]="p.signerId"
                data-preview-dialog
              />
            }
            <div class="flex justify-end">
              <button stButton type="button" (click)="preview.set(null)">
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
  /** A link into Campos: which page to open ("ultima" for the last) and which signer to select. */
  readonly documento = input<string | undefined>();
  readonly pagina = input<string | undefined>();
  readonly firmante = input<string | undefined>();
  /** A link into Datos del sobre: the sender value to focus (FR-05-054). */
  readonly dato = input<string | undefined>();
  protected readonly openAt = computed(() => {
    const pagina = this.pagina();
    if (pagina === 'ultima') return 'last' as const;
    const documentId = this.documento();
    const page = Number(pagina);
    return documentId && page >= 1 ? { documentId, page } : null;
  });

  /** FR-05-060: "Datos del sobre" only while the draft has sender fields. */
  protected readonly steps = computed<readonly Step[]>(() =>
    (this.envelope()?.senderFields.length ?? 0) > 0 ? STEPS : STEPS.filter((s) => s !== 'datos'),
  );
  protected readonly current = computed<Step>(() => {
    const paso = this.paso() ?? '';
    if ((this.steps() as readonly string[]).includes(paso)) return paso as Step;
    // A link to a hidden "datos" (its last sender field removed) lands on the next step.
    return paso === 'datos' ? 'revisar' : 'documentos';
  });
  protected readonly index = computed(() => this.steps().indexOf(this.current()));
  /** The step menu: each step with what it holds so far. */
  protected readonly stepItems = computed<EditorBarStep[]>(() => {
    const env = this.envelope();
    const summary: Record<Step, string | null> = {
      documentos: env ? countLabel(env.documents.length, 'editor.summary.documents') : null,
      destinatarios: env ? countLabel(env.recipients.length, 'editor.summary.recipients') : null,
      campos: env ? countLabel(env.fields.length, 'editor.summary.fields') : null,
      datos: env ? senderCount(env) : null,
      revisar: null,
    };
    return this.steps().map((id) => ({ id, label: STEP_LABELS[id], summary: summary[id] }));
  });
  /** Atrás (or an earlier step) slides in from the left. */
  protected readonly direction = linkedSignal<number, 'forward' | 'back'>({
    source: this.index,
    computation: (i, previous) => (previous && i < previous.source ? 'back' : 'forward'),
  });
  protected readonly saveError = signal<string | null>(null);
  protected readonly confirmDelete = signal(false);
  /** The recipients editor, opened from the Campos step. */
  protected readonly signersOpen = signal(false);
  /** The signer preview, open with whose eyes and which fields. */
  protected readonly preview = signal<{
    signerId: string | null;
    fields: readonly PreviewField[];
  } | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  private readonly router = inject(Router);
  private readonly toasts = inject(ToastService);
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

  /** Changing step drops any link into Campos; a review link sets one. */
  protected go(step: Step, link: Partial<ReviewLink> = {}): void {
    void this.router.navigate([], {
      queryParams: {
        paso: step,
        documento: link.documento,
        pagina: link.pagina,
        firmante: link.firmante,
        dato: link.dato,
      },
    });
  }

  /** FR-03-057 */
  protected async deleteDraft(): Promise<void> {
    this.deleting.set(true);
    try {
      await this.commands.deleteDraft(this.id());
      this.confirmDelete.set(false);
      this.toasts.show(translate('detail.deleted'));
      await this.router.navigate(['/']);
    } catch (error) {
      const m = describeError(error);
      this.deleteError.set(translate(m.key, m.params));
    } finally {
      this.deleting.set(false);
    }
  }

  protected async saveTitle(title: string): Promise<void> {
    try {
      await this.commands.update(this.id(), { title });
      this.saveError.set(null);
    } catch (error) {
      const m = describeError(error);
      this.saveError.set(translate(m.key, m.params));
    }
  }
}
