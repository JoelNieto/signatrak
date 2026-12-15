import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { describeError, PDF_MIME } from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS } from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import { Confirmation } from './confirm';
import { PageImage } from './page-image';
import type { WorkspaceDocument } from './workspace';
import { EditorBackend, type EditorModel } from './editor-backend';

interface UploadState {
  key: string;
  name: string;
  status: 'uploading' | 'error' | 'warning';
  message?: string;
}

/** Paso 1 — Documentos (FR-03-001..007). */
@Component({
  selector: 'st-documents-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    DialogComponent,
    IconComponent,
    InputDirective,
    TranslatePipe,
    PageImage,
  ],
  template: `
    <section class="flex flex-col gap-6">
      <div
        class="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors"
        [class]="
          dragging() ? 'border-brand bg-brand-subtle' : 'border-line-control bg-surface-raised'
        "
        (dragover)="onDragOver($event)"
        (dragleave)="dragging.set(false)"
        (drop)="onDrop($event)"
      >
        <st-icon name="upload" [size]="32" class="text-brand" />
        <p class="text-body">{{ 'documents.dropHint' | t }}</p>
        <label
          stButton
          variant="secondary"
          class="cursor-pointer focus-ring-within"
          [class.opacity-50]="full()"
        >
          <st-icon name="upload" />
          {{ 'action.uploadPdf' | t }}
          <input
            type="file"
            class="sr-only"
            accept="application/pdf,.pdf"
            multiple
            [disabled]="full()"
            (change)="onPick($event)"
          />
        </label>
        <p class="text-body-sm text-ink-muted">{{ 'documents.limits' | t }}</p>
      </div>

      @if (uploads().length > 0) {
        <ul class="flex flex-col gap-2" aria-live="polite">
          @for (u of uploads(); track u.key) {
            <li
              class="flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-body-sm"
              [class]="
                u.status === 'error'
                  ? 'border-danger bg-danger-subtle text-danger'
                  : u.status === 'warning'
                    ? 'border-warning bg-warning-subtle text-warning'
                    : 'border-line text-ink-muted'
              "
              [attr.role]="u.status === 'error' ? 'alert' : null"
            >
              <span>
                @if (u.status === 'uploading') {
                  {{ 'documents.uploading' | t: { nombre: u.name } }}
                } @else {
                  <strong class="font-medium">{{ u.name }}</strong> — {{ u.message }}
                }
              </span>
              @if (u.status !== 'uploading') {
                <button stButton variant="quiet" size="sm" type="button" (click)="dismiss(u.key)">
                  {{ 'action.close' | t }}
                </button>
              }
            </li>
          }
        </ul>
      }

      @if (envelope().documents.length === 0) {
        <p class="text-ink-muted">{{ 'documents.empty' | t }}</p>
      } @else {
        <ol class="flex flex-col gap-2">
          @for (doc of envelope().documents; track doc.id; let first = $first; let last = $last) {
            <li class="flex flex-wrap items-center gap-4 rounded-md border border-line px-4 py-3">
              <span class="text-caption text-ink-muted" aria-hidden="true">{{ doc.order }}</span>
              @if (renaming() === doc.id) {
                <form class="flex flex-1 gap-2" (submit)="rename($event, doc)">
                  <input
                    stInput
                    name="name"
                    [value]="doc.name"
                    [attr.aria-label]="'documents.renamePrompt' | t"
                    maxlength="255"
                  />
                  <button stButton size="sm" type="submit">{{ 'action.save' | t }}</button>
                  <button
                    stButton
                    variant="secondary"
                    size="sm"
                    type="button"
                    (click)="renaming.set(null)"
                  >
                    {{ 'action.cancel' | t }}
                  </button>
                </form>
              } @else {
                <div class="flex min-w-0 flex-1 flex-col">
                  <span class="truncate text-label">{{ doc.name }}</span>
                  <span class="text-body-sm text-ink-muted">
                    {{
                      (doc.pageCount === 1 ? 'documents.pagesOne' : 'documents.pages')
                        | t: { n: doc.pageCount ?? 0 }
                    }}
                    @if (doc.hasExistingSignatures) {
                      · <span class="text-warning">{{ 'upload.hasSignatures' | t }}</span>
                    }
                  </span>
                </div>
                <div class="flex gap-1">
                  <button
                    stButton
                    variant="quiet"
                    size="sm"
                    type="button"
                    [disabled]="first"
                    (click)="move(doc, -1)"
                  >
                    {{ 'action.moveUp' | t }}
                  </button>
                  <button
                    stButton
                    variant="quiet"
                    size="sm"
                    type="button"
                    [disabled]="last"
                    (click)="move(doc, 1)"
                  >
                    {{ 'action.moveDown' | t }}
                  </button>
                  <button
                    stButton
                    variant="quiet"
                    size="sm"
                    type="button"
                    (click)="renaming.set(doc.id)"
                  >
                    {{ 'action.rename' | t }}
                  </button>
                  <button stButton variant="quiet" size="sm" type="button" (click)="askRemove(doc)">
                    {{ 'action.remove' | t }}
                  </button>
                </div>
              }
              <!-- AC-03-01: every page as a thumbnail; one opens in Campos. -->
              @if (doc.pages?.length) {
                <ol
                  class="-mx-1 flex basis-full gap-3 overflow-x-auto px-1 pt-1 pb-2"
                  [attr.aria-label]="'documents.pagesOf' | t: { nombre: doc.name }"
                  data-doc-pages
                >
                  @for (size of doc.pages; track $index; let n = $index) {
                    <li class="w-20 shrink-0">
                      <button
                        type="button"
                        class="group flex w-full flex-col items-center gap-1 rounded-sm focus-ring"
                        [attr.aria-label]="
                          'documents.openPage' | t: { n: n + 1, total: doc.pageCount ?? 0 }
                        "
                        (click)="openPage.emit({ documentId: doc.id, page: n + 1 })"
                      >
                        <span
                          class="relative block w-full overflow-hidden border border-line bg-surface transition-colors duration-(--motion-fast) group-hover:border-brand"
                          [style.aspect-ratio]="size.width + ' / ' + size.height"
                        >
                          <st-page-image [documentId]="doc.id" [page]="n + 1" />
                        </span>
                        <span class="text-caption text-ink-muted tabular-nums" aria-hidden="true">{{
                          n + 1
                        }}</span>
                      </button>
                    </li>
                  }
                </ol>
              }
            </li>
          }
        </ol>
      }
      @if (error()) {
        <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
      }
    </section>

    <st-dialog
      [open]="!!confirmation.pending()"
      [heading]="'action.remove' | t"
      (closed)="confirmation.cancel()"
    >
      <p>{{ confirmation.pending()?.message }}</p>
      <div class="flex justify-end gap-2">
        <button stButton variant="secondary" type="button" (click)="confirmation.cancel()">
          {{ 'action.cancel' | t }}
        </button>
        <button
          stButton
          variant="danger"
          type="button"
          [loading]="confirmation.busy()"
          (click)="confirmation.confirm()"
        >
          {{ confirmation.pending()?.confirmLabel }}
        </button>
      </div>
    </st-dialog>
  `,
})
export class DocumentsStep {
  readonly envelope = input.required<EditorModel>();
  /** A page thumbnail was chosen: the editor opens it in Campos. */
  readonly openPage = output<{ documentId: string; page: number }>();

  protected readonly uploads = signal<UploadState[]>([]);
  protected readonly dragging = signal(false);
  protected readonly renaming = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly confirmation = new Confirmation();
  protected readonly full = computed(
    () => this.envelope().documents.length >= LIMITS.maxDocumentsPerEnvelope,
  );

  private readonly commands = inject(EditorBackend);

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(true);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    void this.uploadAll([...(event.dataTransfer?.files ?? [])]);
  }

  protected onPick(event: Event): void {
    const el = event.target as HTMLInputElement;
    void this.uploadAll([...(el.files ?? [])]);
    el.value = '';
  }

  protected dismiss(key: string): void {
    this.uploads.update((list) => list.filter((u) => u.key !== key));
  }

  /** One at a time, so the document order follows the order the files were chosen. */
  private async uploadAll(files: File[]): Promise<void> {
    for (const file of files) {
      const key = `${file.name}-${file.lastModified}-${Math.random()}`;
      const local = this.precheck(file);
      if (local) {
        this.setUpload({ key, name: file.name, status: 'error', message: translate(local) });
        continue;
      }
      this.setUpload({ key, name: file.name, status: 'uploading' });
      try {
        const result = await this.commands.upload(this.envelope().id, file);
        await this.commands.refresh(this.envelope().id);
        if (result.warnings.includes('hasSignatures')) {
          this.setUpload({
            key,
            name: file.name,
            status: 'warning',
            message: translate('upload.hasSignatures'),
          });
        } else {
          this.dismiss(key);
        }
      } catch (error) {
        const m = describeError(error);
        this.setUpload({
          key,
          name: file.name,
          status: 'error',
          message: translate(m.key, m.params),
        });
      }
    }
  }

  /** The server checks again by content (BR-03-02); this saves a pointless upload. */
  private precheck(file: File): MessageKey | null {
    const isPdf = file.type === PDF_MIME || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) return 'upload.invalidType';
    if (file.size > LIMITS.maxPdfBytes) return 'upload.tooLarge';
    return null;
  }

  private setUpload(state: UploadState): void {
    this.uploads.update((list) =>
      list.some((u) => u.key === state.key)
        ? list.map((u) => (u.key === state.key ? state : u))
        : [...list, state],
    );
  }

  protected async move(doc: WorkspaceDocument, delta: -1 | 1): Promise<void> {
    const ids = this.envelope().documents.map((d) => d.id);
    const i = ids.indexOf(doc.id);
    [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
    await this.attempt(() => this.commands.reorderDocuments(this.envelope().id, ids));
  }

  protected async rename(event: Event, doc: WorkspaceDocument): Promise<void> {
    event.preventDefault();
    const name = new FormData(event.target as HTMLFormElement).get('name') as string;
    await this.attempt(() => this.commands.renameDocument(this.envelope().id, doc.id, name));
    this.renaming.set(null);
  }

  protected askRemove(doc: WorkspaceDocument): void {
    this.confirmation.ask(
      translate('documents.removeConfirm', { nombre: doc.name }),
      translate('action.remove'),
      () => this.attempt(() => this.commands.removeDocument(this.envelope().id, doc.id)),
    );
  }

  private async attempt(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
      this.error.set(null);
    } catch (error) {
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
    }
  }
}
