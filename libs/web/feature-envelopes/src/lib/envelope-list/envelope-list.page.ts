import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  ElementRef,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query';
import {
  describeError,
  EnvelopeCommands,
  EnvelopeQueries,
  ENVELOPE_LIST_PAGE_SIZE,
  MemberSigning,
  ENVELOPE_VIEWS,
  quickFilterForView,
  type EnvelopeListQuery,
  type EnvelopeQuickFilter,
  type SenderAction,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  PaginationComponent,
  StatusBadge,
  ToastService,
  TranslatePipe,
} from '@signatrak/web/ui';
import { formatDateTime, translate, type MessageKey } from '@signatrak/shared/i18n';
import { Confirmation } from '../editor/confirm';
import { envelopeMorphName } from '../motion/morph';

type EnvelopeRow = EnvelopeListQuery['envelopes']['items'][number];
type SealedPart = 'documents' | 'certificate';

/** The actions a row's menu offers; the rest (void, remind, correct) need the detail page. */
const ROW_MENU_ACTIONS: readonly SenderAction[] = ['duplicate', 'download', 'delete'];

const VIEW_LABELS: Record<EnvelopeQuickFilter, MessageKey> = {
  needsMySignature: 'envelopes.filter.needsMySignature',
  waitingForOthers: 'envelopes.filter.waitingForOthers',
  drafts: 'envelopes.filter.drafts',
  completed: 'envelopes.filter.completed',
  expiredOrDeclined: 'envelopes.filter.expiredOrDeclined',
};

interface ViewTab {
  /** null: Todos, the unfiltered list. */
  slug: string | null;
  quick: EnvelopeQuickFilter | null;
  label: MessageKey;
  /** The count asks something of this member. */
  urgent: boolean;
}

/** FR-03-061: Todos, then each view in the order of ENVELOPE_VIEWS. */
const VIEW_TABS: ViewTab[] = [
  { slug: null, quick: null, label: 'envelopes.filter.all', urgent: false },
  ...ENVELOPE_VIEWS.map((v) => ({
    slug: v.slug,
    quick: v.quick,
    label: VIEW_LABELS[v.quick],
    urgent: v.quick === 'needsMySignature',
  })),
];

/** Inicio / Sobres (FR-03-060..062). */
@Component({
  selector: 'st-envelope-list-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    DialogComponent,
    IconComponent,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    NgTemplateOutlet,
    PaginationComponent,
    RouterLink,
    StatusBadge,
    TranslatePipe,
  ],
  template: `
    <div class="page flex flex-col gap-8">
      <header class="flex flex-wrap items-center justify-between gap-4">
        <h1 class="text-heading-lg" data-list-heading>{{ 'envelopes.title' | t }}</h1>
        <!--
          FR-05-034, audit N7: one "Nuevo sobre" split button (Subir documentos / Desde plantilla).
          From 768 px the sidebar carries it, so the page shows it on phones only.
        -->
        <st-menu
          class="md:hidden"
          [label]="'shell.newEnvelope.menu' | t"
          placement="below-end"
          panelClass="w-60"
        >
          <div stMenuAnchor class="flex">
            <button
              stButton
              variant="primary"
              type="button"
              class="rounded-r-none!"
              [loading]="creating()"
              (click)="newEnvelope()"
            >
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
          <button stMenuItem type="button" (click)="newEnvelope()">
            <st-icon name="upload" />
            {{ 'shell.newEnvelope.upload' | t }}
          </button>
          <a stMenuItem routerLink="/plantillas" [queryParams]="{ elegir: 1 }" data-from-template>
            <st-icon name="layout" />
            {{ 'templates.newEnvelope.fromTemplate' | t }}
          </a>
        </st-menu>
      </header>
      @if (createError()) {
        <p
          class="rounded-md border border-danger bg-danger-subtle px-4 py-3 text-danger"
          role="alert"
        >
          {{ createError() }}
        </p>
      }

      <!--
        FR-03-061: the views as pill tabs. They are links (the view lives in ?vista=), so the
        address can be shared and Back returns to the previous view.
      -->
      <nav
        #viewTabs
        class="-mx-4 -mt-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6"
        [attr.aria-label]="'envelopes.views' | t"
        data-view-tabs
      >
        <ul class="flex w-max gap-2 py-1">
          @for (tab of tabs; track tab.slug) {
            <li>
              <a
                class="flex h-9 items-center gap-2 rounded-pill border px-3.5 text-label whitespace-nowrap focus-ring transition-colors duration-(--motion-fast)"
                [class]="
                  quick() === tab.quick
                    ? 'border-brand bg-brand-subtle text-brand'
                    : 'border-line bg-surface text-ink-muted hover:bg-surface-raised hover:text-ink'
                "
                routerLink="/"
                [queryParams]="{ vista: tab.slug }"
                [attr.aria-current]="quick() === tab.quick ? 'page' : null"
                [attr.data-view]="tab.quick ?? 'all'"
              >
                {{ tab.label | t }}
                @if (countOf(tab.quick); as n) {
                  <span
                    class="min-w-5 rounded-pill px-1.5 text-center text-caption"
                    [class]="
                      tab.urgent
                        ? 'bg-brand text-on-brand'
                        : quick() === tab.quick
                          ? 'bg-surface text-brand'
                          : 'bg-surface-sunken text-ink-muted'
                    "
                    data-view-count
                    >{{ n > 999 ? '999+' : n }}</span
                  >
                }
              </a>
            </li>
          }
        </ul>
      </nav>

      <div class="flex flex-col gap-4">
        <!-- Audit A3: label, search icon and a clear button. -->
        <div class="flex flex-col gap-1 sm:max-w-sm">
          <label class="text-label" for="st-envelope-search">{{ 'envelopes.search' | t }}</label>
          <div class="relative">
            <st-icon
              name="search"
              class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted"
            />
            <input
              id="st-envelope-search"
              type="search"
              class="h-11 w-full rounded-sm border border-line-control bg-surface pr-10 pl-10 text-body focus-ring [&::-webkit-search-cancel-button]:hidden"
              [value]="search()"
              (input)="onSearch($event)"
            />
            @if (search()) {
              <button
                type="button"
                class="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-sm text-ink-muted focus-ring hover:text-ink"
                [attr.aria-label]="'action.clearSearch' | t"
                (click)="clearSearch()"
              >
                <st-icon name="x" />
              </button>
            }
          </div>
        </div>
      </div>

      <!-- Audit R1: cards on phones (XR-08: view and sign), the table from 768 px. -->
      <ul class="flex flex-col gap-3 md:hidden" data-envelope-cards>
        @if (envelopes.isPending()) {
          @for (row of skeletonRows; track row) {
            <li class="h-24 animate-pulse rounded-lg bg-surface-sunken"></li>
          }
        } @else if (!envelopes.isError()) {
          @for (envelope of items(); track envelope.id) {
            <li
              class="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4"
              [attr.data-flash]="flashing().has(envelope.id) ? '' : null"
              [style.--st-flash]="flashColour(envelope.status)"
            >
              <a
                class="self-start text-label focus-ring hover:underline"
                style="view-transition-class: st-morph"
                [style.view-transition-name]="morphName(envelope.id)"
                [routerLink]="
                  envelope.status === 'draft'
                    ? ['/sobres', envelope.id, 'editar']
                    : ['/sobres', envelope.id]
                "
                >{{ envelope.title }}</a
              >
              <p class="truncate text-body-sm text-ink-muted">
                {{ recipientNames(envelope.recipients) }}
              </p>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <st-status-badge [status]="envelope.status" />
                <span class="flex items-center gap-1 text-caption text-ink-muted">
                  {{ format(envelope.lastActivityAt) }}
                  <ng-container *ngTemplateOutlet="rowMenu; context: { $implicit: envelope }" />
                </span>
              </div>
              @if (envelope.canSign) {
                <button
                  stButton
                  type="button"
                  [loading]="signingId() === envelope.id"
                  [attr.aria-label]="signLabel(envelope.title)"
                  (click)="sign(envelope.id)"
                >
                  {{ 'action.sign' | t }}
                </button>
              }
            </li>
          } @empty {
            <li class="rounded-lg border border-line p-6 text-center text-ink-muted">
              {{ 'envelopes.empty' | t }}
            </li>
          }
        }
      </ul>

      <div class="hidden overflow-x-auto rounded-lg border border-line md:block">
        <table class="w-full text-left text-body-sm">
          <thead class="bg-surface-sunken text-label text-ink-muted">
            <tr>
              <th class="px-4 py-3">{{ 'envelopes.column.title' | t }}</th>
              <th class="px-4 py-3">{{ 'envelopes.column.recipients' | t }}</th>
              <th class="px-4 py-3">{{ 'envelopes.column.status' | t }}</th>
              <th class="px-4 py-3">{{ 'envelopes.column.lastActivity' | t }}</th>
              <th class="w-14 px-2 py-3">
                <span class="sr-only">{{ 'envelopes.column.actions' | t }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            @if (envelopes.isPending()) {
              @for (row of skeletonRows; track row) {
                <tr class="border-t border-line">
                  <td class="px-4 py-3" colspan="5">
                    <div class="h-5 w-full animate-pulse rounded-sm bg-surface-sunken"></div>
                  </td>
                </tr>
              }
            } @else if (envelopes.isError()) {
              <tr class="border-t border-line">
                <td class="px-4 py-12 text-center" colspan="5" role="alert">
                  <p class="text-danger">{{ 'envelopes.loadError' | t }}</p>
                  <button
                    stButton
                    variant="secondary"
                    size="sm"
                    type="button"
                    class="mt-3"
                    (click)="envelopes.refetch()"
                  >
                    {{ 'action.retry' | t }}
                  </button>
                </td>
              </tr>
            } @else {
              @for (envelope of items(); track envelope.id) {
                <!-- Motion: a live status change briefly tints the row. -->
                <tr
                  class="border-t border-line hover:bg-surface-raised"
                  [attr.data-flash]="flashing().has(envelope.id) ? '' : null"
                  [style.--st-flash]="flashColour(envelope.status)"
                >
                  <td class="px-4 py-3 font-medium">
                    <!-- Motion: the title morphs into the detail page's heading. -->
                    <a
                      class="inline-block focus-ring hover:underline"
                      style="view-transition-class: st-morph"
                      [style.view-transition-name]="morphName(envelope.id)"
                      [routerLink]="
                        envelope.status === 'draft'
                          ? ['/sobres', envelope.id, 'editar']
                          : ['/sobres', envelope.id]
                      "
                      >{{ envelope.title }}</a
                    >
                  </td>
                  <td class="px-4 py-3 text-ink-muted">
                    {{ recipientNames(envelope.recipients) }}
                  </td>
                  <td class="px-4 py-3">
                    <div class="flex flex-wrap items-center gap-2">
                      <st-status-badge [status]="envelope.status" />
                      @if (envelope.canSign) {
                        <!-- FR-03-064: opens the signing ceremony (FR-04-004). -->
                        <button
                          stButton
                          size="sm"
                          type="button"
                          [loading]="signingId() === envelope.id"
                          [attr.aria-label]="signLabel(envelope.title)"
                          (click)="sign(envelope.id)"
                        >
                          {{ 'action.sign' | t }}
                        </button>
                      }
                    </div>
                  </td>
                  <td class="px-4 py-3 whitespace-nowrap text-ink-muted">
                    {{ format(envelope.lastActivityAt) }}
                  </td>
                  <td class="px-2 py-2 text-right">
                    <ng-container *ngTemplateOutlet="rowMenu; context: { $implicit: envelope }" />
                  </td>
                </tr>
              } @empty {
                <tr class="border-t border-line">
                  <td class="px-4 py-12 text-center text-ink-muted" colspan="5">
                    {{ 'envelopes.empty' | t }}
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
        [total]="total()"
        (pageChange)="page.set($event)"
      />
    </div>

    <!-- The row's occasional actions (audit L4), as the server allows them (FRD-03 states). -->
    <ng-template #rowMenu let-envelope>
      @if (hasMenu(envelope)) {
        <st-menu
          class="inline-block"
          [label]="rowActionsLabel(envelope.title)"
          placement="below-end"
          fixed
          panelClass="w-64"
        >
          <button
            stMenuTrigger
            type="button"
            class="grid size-9 place-items-center rounded-md text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
            [attr.aria-label]="rowActionsLabel(envelope.title)"
            [attr.aria-busy]="busyId() === envelope.id"
            data-row-actions
          >
            <st-icon name="more" />
          </button>
          @if (can(envelope, 'duplicate')) {
            <button stMenuItem type="button" (click)="duplicate(envelope)">
              <st-icon name="file" />
              {{ 'action.duplicate' | t }}
            </button>
          }
          @if (can(envelope, 'download')) {
            <!-- FR-06-050 -->
            <button stMenuItem type="button" (click)="download(envelope, 'documents')">
              <st-icon name="download" />
              {{ 'seal.download.documents' | t }}
            </button>
            <button stMenuItem type="button" (click)="download(envelope, 'certificate')">
              <st-icon name="check-circle" />
              {{ 'seal.download.certificate' | t }}
            </button>
          }
          @if (can(envelope, 'delete')) {
            @if (can(envelope, 'duplicate') || can(envelope, 'download')) {
              <hr class="my-1 border-line" />
            }
            <button stMenuItem tone="danger" type="button" (click)="askDelete(envelope)">
              <st-icon name="trash" />
              {{ 'action.deleteDraft' | t }}
            </button>
          }
        </st-menu>
      }
    </ng-template>

    <st-dialog
      [open]="!!confirmation.pending()"
      [heading]="'action.deleteDraft' | t"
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
export class EnvelopeListPage {
  protected readonly tabs = VIEW_TABS;
  protected readonly skeletonRows = [1, 2, 3];
  /** `?vista=`: the envelope view chosen in the tabs (FR-03-061). */
  readonly vista = input<string | undefined>();
  protected readonly quick = computed(() => quickFilterForView(this.vista()));
  /** Back to the first page whenever the view changes. */
  protected readonly page = linkedSignal({ source: this.quick, computation: () => 1 });
  protected readonly search = signal('');

  private readonly filter = computed(() => ({
    quick: this.quick() ?? undefined,
    search: this.search().trim() || undefined,
  }));

  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  private readonly queries = inject(EnvelopeQueries);
  private readonly commands = inject(EnvelopeCommands);
  private readonly router = inject(Router);
  private readonly signing = inject(MemberSigning);

  protected readonly envelopes = injectQuery(() => ({
    ...this.queries.list(this.filter(), this.page()),
    placeholderData: (previous) => previous,
  }));

  protected readonly items = computed(() => this.envelopes.data()?.envelopes.items ?? []);

  /** The same live counts the sidebar used to show, now on the tabs. */
  private readonly counts = injectQuery(() => this.queries.counts());

  protected countOf(quick: EnvelopeQuickFilter | null): number {
    const counts = this.counts.data();
    return counts ? counts[quick ?? 'all'] : 0;
  }

  /** Rows whose status just changed under the member's eyes (live updates). */
  protected readonly flashing = signal<ReadonlySet<string>>(new Set());
  private readonly seen = new Map<string, string>();

  private readonly viewTabs = viewChild<ElementRef<HTMLElement>>('viewTabs');

  constructor() {
    // On narrow screens the tabs scroll sideways: keep the current one in sight.
    afterRenderEffect(() => {
      this.quick();
      const current = this.viewTabs()?.nativeElement.querySelector('[aria-current="page"]');
      current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
    effect(() => {
      const changed: string[] = [];
      for (const e of this.items()) {
        const before = this.seen.get(e.id);
        if (before && before !== e.status) changed.push(e.id);
        this.seen.set(e.id, e.status);
      }
      if (changed.length === 0) return;
      untracked(() => this.flashing.set(new Set([...this.flashing(), ...changed])));
      setTimeout(() => {
        const next = new Set(this.flashing());
        changed.forEach((id) => next.delete(id));
        this.flashing.set(next);
      }, 1000);
    });
  }

  protected flashColour(status: string): string {
    if (status === 'completed') return 'var(--success-subtle)';
    if (status === 'declined' || status === 'expired' || status === 'voided') {
      return 'var(--danger-subtle)';
    }
    return 'var(--brand-subtle)';
  }
  protected readonly pageSize = ENVELOPE_LIST_PAGE_SIZE;
  protected readonly total = computed(() => this.envelopes.data()?.envelopes.total ?? 0);

  protected readonly confirmation = new Confirmation();
  /** The row whose menu action is running. */
  protected readonly busyId = signal<string | null>(null);
  private readonly document = inject(DOCUMENT);
  private readonly toasts = inject(ToastService);

  protected can(envelope: EnvelopeRow, action: SenderAction): boolean {
    return envelope.allowedActions.includes(action);
  }

  protected hasMenu(envelope: EnvelopeRow): boolean {
    return ROW_MENU_ACTIONS.some((a) => this.can(envelope, a));
  }

  protected rowActionsLabel(title: string): string {
    return translate('envelopes.rowActions', { titulo: title });
  }

  /** FR-03-056: the copy opens in the editor. */
  protected duplicate(envelope: EnvelopeRow): Promise<void> {
    return this.onRow(envelope, async () => {
      const copyId = await this.commands.duplicate(envelope.id);
      await this.router.navigate(['/sobres', copyId, 'editar']);
    });
  }

  /** FR-06-050: a short-lived signed URL, opened in place so the browser downloads it. */
  protected download(envelope: EnvelopeRow, part: SealedPart): Promise<void> {
    return this.onRow(envelope, async () => {
      this.openUrl(await this.commands.sealedDownloadUrl(envelope.id, part));
    });
  }

  /** Separate so tests can observe navigation without leaving jsdom. */
  protected openUrl(url: string): void {
    this.document.defaultView?.location.assign(url);
  }

  protected askDelete(envelope: EnvelopeRow): void {
    this.confirmation.ask(translate('detail.deleteConfirm'), translate('action.deleteDraft'), () =>
      this.onRow(envelope, async () => {
        await this.commands.deleteDraft(envelope.id);
        this.toasts.show(translate('detail.deleted'));
        // The last row of a later page: show the page before it.
        if (this.items().length === 1 && this.page() > 1) this.page.set(this.page() - 1);
      }),
    );
  }

  private async onRow(envelope: EnvelopeRow, action: () => Promise<void>): Promise<void> {
    this.busyId.set(envelope.id);
    this.createError.set(null);
    try {
      await action();
    } catch (error) {
      const m = describeError(error);
      this.createError.set(translate(m.key, m.params));
    } finally {
      this.busyId.set(null);
    }
  }

  /** FR-03-001: a new envelope starts as an untitled draft in the editor. */
  protected async newEnvelope(): Promise<void> {
    this.creating.set(true);
    this.createError.set(null);
    try {
      const id = await this.commands.createDraft();
      await this.router.navigate(['/sobres', id, 'editar']);
    } catch (error) {
      const m = describeError(error);
      this.createError.set(translate(m.key, m.params));
    } finally {
      this.creating.set(false);
    }
  }

  protected readonly signingId = signal<string | null>(null);

  protected async sign(envelopeId: string): Promise<void> {
    this.signingId.set(envelopeId);
    this.createError.set(null);
    try {
      const { token } = await this.signing.start(envelopeId);
      await this.router.navigate(['/firmar', token]);
    } catch (error) {
      const m = describeError(error);
      this.createError.set(translate(m.key, m.params));
    } finally {
      this.signingId.set(null);
    }
  }

  protected signLabel(title: string): string {
    return translate('envelopes.signTitle', { titulo: title });
  }

  protected clearSearch(): void {
    this.search.set('');
    this.page.set(1);
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.page.set(1);
  }

  protected morphName(id: string): string {
    return envelopeMorphName(id);
  }

  protected recipientNames(recipients: readonly { name: string }[]): string {
    return recipients.map((r) => r.name).join(', ');
  }

  protected format(value: string): string {
    return formatDateTime(value);
  }
}
