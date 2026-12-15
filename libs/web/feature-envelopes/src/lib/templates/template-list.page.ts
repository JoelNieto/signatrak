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
  SessionState,
  TemplateCommands,
  TemplateQueries,
  type TemplateListQuery,
  type TemplateScope,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  PaginationComponent,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS } from '@signatrak/shared/domain';
import { formatDateTime, translate } from '@signatrak/shared/i18n';
import { Confirmation } from '../editor/confirm';
import { UseTemplateDialog } from './use-template.dialog';

type TemplateRow = TemplateListQuery['templates'][number];

/** The list arrives whole (at most 500, BR-05-07) and is paged here. */
export const TEMPLATE_PAGE_SIZE = 10;

/** Plantillas (FR-05-040..043); with ?elegir=1 it is the "Desde plantilla" picker (FR-05-034). */
@Component({
  selector: 'st-template-list-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ButtonDirective,
    DialogComponent,
    IconComponent,
    InputDirective,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    PaginationComponent,
    TranslatePipe,
    UseTemplateDialog,
  ],
  template: `
    <div class="page flex flex-col gap-8">
      <header class="flex flex-wrap items-center justify-between gap-4">
        <h1 class="text-heading-lg">{{ 'templates.title' | t }}</h1>
        <button stButton type="button" (click)="creating.set(true)" data-new-template>
          {{ 'templates.new' | t }}
        </button>
      </header>

      @if (picking()) {
        <p
          class="rounded-md border border-brand bg-brand-subtle px-4 py-3 text-brand"
          role="status"
        >
          {{ 'templates.pick' | t }}
        </p>
      }
      @if (error()) {
        <p
          class="rounded-md border border-danger bg-danger-subtle px-4 py-3 text-danger"
          role="alert"
        >
          {{ error() }}
        </p>
      }

      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap gap-2" role="tablist">
          @for (s of scopes; track s.value) {
            <button
              type="button"
              role="tab"
              class="h-9 rounded-pill border px-3 text-label focus-ring"
              [class]="
                scope() === s.value
                  ? 'border-brand bg-brand-subtle text-brand'
                  : 'border-line bg-surface text-ink-muted hover:bg-surface-raised'
              "
              [attr.aria-selected]="scope() === s.value"
              (click)="scope.set(s.value)"
            >
              {{ s.label | t }}
            </button>
          }
        </div>
        <div class="flex flex-col gap-1 sm:max-w-sm">
          <label class="text-label" for="st-template-search">{{ 'templates.search' | t }}</label>
          <div class="relative">
            <st-icon
              name="search"
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
            />
            <input
              stInput
              id="st-template-search"
              type="search"
              class="w-full pr-10 pl-10 [&::-webkit-search-cancel-button]:hidden"
              [value]="search()"
              (input)="onSearch($event)"
            />
            @if (search()) {
              <button
                type="button"
                class="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-sm text-ink-muted focus-ring hover:text-ink"
                [attr.aria-label]="'action.clearSearch' | t"
                (click)="search.set(''); page.set(1)"
              >
                <st-icon name="x" />
              </button>
            }
          </div>
        </div>
      </div>

      <div class="overflow-x-auto rounded-lg border border-line">
        <table class="w-full text-left text-body-sm">
          <thead class="bg-surface-sunken text-label text-ink-muted">
            <tr>
              <th class="px-4 py-3">{{ 'templates.column.name' | t }}</th>
              <th class="hidden px-4 py-3 md:table-cell">{{ 'templates.column.roles' | t }}</th>
              <th class="hidden px-4 py-3 md:table-cell">{{ 'templates.column.owner' | t }}</th>
              <th class="hidden px-4 py-3 md:table-cell">{{ 'templates.column.updated' | t }}</th>
              <th class="hidden px-4 py-3 text-right md:table-cell">
                {{ 'templates.column.used' | t }}
              </th>
              <th class="px-4 py-3">
                <span class="sr-only">{{ 'templates.column.actions' | t }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            @if (list.isPending()) {
              <tr class="border-t border-line">
                <td class="px-4 py-3" colspan="6">
                  <div class="h-5 w-full animate-pulse rounded-sm bg-surface-sunken"></div>
                </td>
              </tr>
            } @else if (list.isError()) {
              <tr class="border-t border-line">
                <td class="px-4 py-12 text-center" colspan="6" role="alert">
                  <p class="text-danger">{{ 'templates.loadError' | t }}</p>
                  <button
                    stButton
                    variant="secondary"
                    size="sm"
                    type="button"
                    class="mt-3"
                    (click)="list.refetch()"
                  >
                    {{ 'action.retry' | t }}
                  </button>
                </td>
              </tr>
            } @else {
              @for (t of pageItems(); track t.id) {
                <tr
                  class="border-t border-line align-top hover:bg-surface-raised"
                  data-template-row
                >
                  <td class="px-4 py-3">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium">{{ t.name }}</span>
                      @if (t.shared) {
                        <span
                          class="rounded-pill bg-brand-subtle px-2 py-0.5 text-caption text-brand"
                        >
                          {{ 'templates.badge.shared' | t }}
                        </span>
                      }
                      @if (t.gaps.length > 0) {
                        <span
                          class="rounded-pill bg-warning-subtle px-2 py-0.5 text-caption text-warning"
                          [title]="'templates.incomplete' | t"
                        >
                          {{ 'templates.badge.incomplete' | t }}
                        </span>
                      }
                    </div>
                    @if (t.description) {
                      <p class="mt-1 text-ink-muted">{{ t.description }}</p>
                    }
                  </td>
                  <!-- Audit R1: on phones the row keeps the name and its actions. -->
                  <td class="hidden px-4 py-3 text-ink-muted md:table-cell">{{ roleNames(t) }}</td>
                  <td class="hidden px-4 py-3 text-ink-muted md:table-cell">{{ t.ownerName }}</td>
                  <td class="hidden px-4 py-3 text-ink-muted md:table-cell">
                    {{ format(t.updatedAt) }}
                  </td>
                  <td class="hidden px-4 py-3 text-right tabular-nums md:table-cell">
                    {{ t.timesUsed }}
                  </td>
                  <td class="px-4 py-3">
                    <div class="flex items-center justify-end gap-1 whitespace-nowrap">
                      <button
                        stButton
                        size="sm"
                        type="button"
                        [disabled]="t.gaps.length > 0"
                        [title]="t.gaps.length > 0 ? ('templates.incomplete' | t) : ''"
                        (click)="using.set(t.id)"
                      >
                        {{ 'templates.action.use' | t }}
                      </button>
                      <!-- The occasional actions sit in the row's menu; picking a template only uses it. -->
                      @if (!picking()) {
                        <st-menu
                          [label]="'templates.rowActions' | t: { nombre: t.name }"
                          placement="below-end"
                          fixed
                          panelClass="w-56"
                        >
                          <button
                            stMenuTrigger
                            type="button"
                            class="grid size-9 place-items-center rounded-md text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
                            [attr.aria-label]="'templates.rowActions' | t: { nombre: t.name }"
                            [attr.aria-busy]="busyId() === t.id"
                            data-row-actions
                          >
                            <st-icon name="more" />
                          </button>
                          @if (t.canEdit) {
                            <a stMenuItem [routerLink]="['/plantillas', t.id, 'editar']">
                              <st-icon name="pen" />
                              {{ 'templates.action.edit' | t }}
                            </a>
                          }
                          <button stMenuItem type="button" (click)="duplicate(t)">
                            <st-icon name="file" />
                            {{ 'templates.action.duplicate' | t }}
                          </button>
                          @if (t.ownerId === memberId()) {
                            <button stMenuItem type="button" (click)="askShare(t)">
                              <st-icon name="users" />
                              {{
                                (t.shared ? 'templates.action.unshare' : 'templates.action.share')
                                  | t
                              }}
                            </button>
                          }
                          @if (t.canEdit) {
                            <hr class="my-1 border-line" />
                            <button stMenuItem tone="danger" type="button" (click)="askDelete(t)">
                              <st-icon name="trash" />
                              {{ 'templates.action.delete' | t }}
                            </button>
                          }
                        </st-menu>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr class="border-t border-line">
                  <td class="px-4 py-12 text-center text-ink-muted" colspan="6">
                    {{ emptyText() | t }}
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>

      <st-pagination
        [page]="page()"
        [pageSize]="pageSize"
        [total]="items().length"
        (pageChange)="page.set($event)"
      />
    </div>

    <st-dialog [open]="creating()" [heading]="'templates.new' | t" (closed)="creating.set(false)">
      <form class="flex flex-col gap-4" (submit)="create($event)">
        <label class="flex flex-col gap-1">
          <span class="text-label">{{ 'templates.create.name' | t }}</span>
          <input stInput name="name" required [attr.maxlength]="maxName" />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-label">{{ 'templates.create.description' | t }}</span>
          <textarea
            stInput
            name="description"
            rows="3"
            [attr.maxlength]="maxDescription"
          ></textarea>
        </label>
        @if (createError()) {
          <p class="text-body-sm text-danger" role="alert">{{ createError() }}</p>
        }
        <div class="flex justify-end gap-2">
          <button stButton variant="secondary" type="button" (click)="creating.set(false)">
            {{ 'action.cancel' | t }}
          </button>
          <button stButton type="submit" [loading]="saving()">
            {{ 'templates.create.submit' | t }}
          </button>
        </div>
      </form>
    </st-dialog>

    <st-dialog
      [open]="!!confirmation.pending()"
      [heading]="'templates.title' | t"
      (closed)="confirmation.cancel()"
    >
      <p>{{ confirmation.pending()?.message }}</p>
      <div class="flex justify-end gap-2">
        <button stButton variant="secondary" type="button" (click)="confirmation.cancel()">
          {{ 'action.cancel' | t }}
        </button>
        <button
          stButton
          type="button"
          [loading]="confirmation.busy()"
          (click)="confirmation.confirm()"
        >
          {{ confirmation.pending()?.confirmLabel }}
        </button>
      </div>
    </st-dialog>

    @if (using(); as id) {
      <st-use-template-dialog [templateId]="id" (closed)="using.set(null)" />
    }
  `,
})
export class TemplateListPage {
  /** Query param from "Nuevo sobre > Desde plantilla". */
  readonly elegir = input<string | undefined>();

  protected readonly scopes: {
    value: TemplateScope;
    label: 'templates.tab.mine' | 'templates.tab.shared';
  }[] = [
    { value: 'mine', label: 'templates.tab.mine' },
    { value: 'shared', label: 'templates.tab.shared' },
  ];
  protected readonly maxName = LIMITS.maxTemplateNameLength;
  protected readonly maxDescription = LIMITS.maxTemplateDescriptionLength;
  protected readonly scope = signal<TemplateScope>('mine');
  protected readonly search = signal('');
  protected readonly creating = signal(false);
  protected readonly saving = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly using = signal<string | null>(null);
  protected readonly confirmation = new Confirmation();

  private readonly queries = inject(TemplateQueries);
  private readonly commands = inject(TemplateCommands);
  private readonly session = inject(SessionState);
  private readonly router = inject(Router);

  protected readonly picking = computed(() => !!this.elegir());
  protected readonly memberId = computed(() => this.session.member()?.id ?? null);
  protected readonly list = injectQuery(() => ({
    ...this.queries.list({
      scope: this.scope(),
      search: this.search().trim() || undefined,
    }),
    placeholderData: (previous) => previous,
  }));
  protected readonly items = computed(() => this.list.data()?.templates ?? []);
  protected readonly pageSize = TEMPLATE_PAGE_SIZE;
  /** Back to the first page when the tab or the search changes. */
  protected readonly page = linkedSignal({
    source: () => [this.scope(), this.search().trim()] as const,
    computation: () => 1,
  });
  protected readonly pageItems = computed(() => {
    // A page emptied by a delete falls back to the last one that has rows.
    const last = Math.max(1, Math.ceil(this.items().length / this.pageSize));
    const page = Math.min(this.page(), last);
    return this.items().slice((page - 1) * this.pageSize, page * this.pageSize);
  });
  protected readonly emptyText = computed(() => {
    if (this.search().trim()) return 'templates.noMatches' as const;
    return this.scope() === 'shared'
      ? ('templates.emptyShared' as const)
      : ('templates.empty' as const);
  });

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected roleNames(t: TemplateRow): string {
    return t.roleSummaries.map((r) => r.name).join(', ');
  }

  protected format(value: string): string {
    return formatDateTime(value);
  }

  /** FR-05-001: a template starts with its name; documents are added in the editor. */
  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.target as HTMLFormElement);
    this.saving.set(true);
    this.createError.set(null);
    try {
      const id = await this.commands.create(
        String(form.get('name') ?? ''),
        String(form.get('description') ?? '') || null,
      );
      this.creating.set(false);
      await this.router.navigate(['/plantillas', id, 'editar']);
    } catch (error) {
      this.createError.set(this.describe(error));
    } finally {
      this.saving.set(false);
    }
  }

  /** FR-05-042: a private copy, opened in the editor. */
  protected async duplicate(t: TemplateRow): Promise<void> {
    this.busyId.set(t.id);
    this.error.set(null);
    try {
      const id = await this.commands.duplicate(t.id);
      await this.router.navigate(['/plantillas', id, 'editar']);
    } catch (error) {
      this.error.set(this.describe(error));
    } finally {
      this.busyId.set(null);
    }
  }

  /** FR-05-041 */
  protected askShare(t: TemplateRow): void {
    const organization =
      this.session
        .member()
        ?.organizations.find((o) => o.id === this.session.member()?.activeOrganizationId)?.name ??
      '';
    const message = t.shared
      ? translate('templates.unshare.confirm', { nombre: t.name })
      : translate('templates.share.confirm', { organizacion: organization });
    const label = translate(t.shared ? 'templates.action.unshare' : 'templates.action.share');
    this.confirmation.ask(message, label, () =>
      this.attempt(() => this.commands.setShared(t.id, !t.shared)),
    );
  }

  /** FR-05-043 */
  protected askDelete(t: TemplateRow): void {
    this.confirmation.ask(
      translate('templates.delete.confirm', { nombre: t.name }),
      translate('templates.action.delete'),
      () => this.attempt(() => this.commands.delete(t.id)),
    );
  }

  private async attempt(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
      this.error.set(null);
    } catch (error) {
      this.error.set(this.describe(error));
    }
  }

  private describe(error: unknown): string {
    const m = describeError(error);
    return translate(m.key, m.params);
  }
}
