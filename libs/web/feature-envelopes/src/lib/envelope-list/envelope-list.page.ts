import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query';
import {
  describeError,
  EnvelopeCommands,
  EnvelopeQueries,
  ENVELOPE_LIST_PAGE_SIZE,
  MemberSigning,
  quickFilterForView,
  viewForQuickFilter,
  type EnvelopeQuickFilter,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  IconComponent,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  StatusBadge,
  TranslatePipe,
} from '@signatrak/web/ui';
import { formatDateTime, translate, type MessageKey } from '@signatrak/shared/i18n';
import { envelopeMorphName } from '../motion/morph';

const QUICK_FILTERS: { value: EnvelopeQuickFilter; label: MessageKey }[] = [
  { value: 'needsMySignature', label: 'envelopes.filter.needsMySignature' },
  { value: 'waitingForOthers', label: 'envelopes.filter.waitingForOthers' },
  { value: 'completed', label: 'envelopes.filter.completed' },
  { value: 'drafts', label: 'envelopes.filter.drafts' },
  { value: 'expiredOrDeclined', label: 'envelopes.filter.expiredOrDeclined' },
];

/** Inicio / Sobres (FR-03-060..062). */
@Component({
  selector: 'st-envelope-list-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    IconComponent,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    RouterLink,
    StatusBadge,
    TranslatePipe,
  ],
  template: `
    <div class="page flex flex-col gap-8">
      <header class="flex flex-wrap items-center justify-between gap-4">
        <h1 class="text-heading-lg" data-list-heading>{{ heading() | t }}</h1>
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

        <!-- From 768 px the sidebar lists the views; the chips stay for phones. -->
        <div
          class="flex flex-wrap gap-2 md:hidden"
          role="group"
          [attr.aria-label]="'envelopes.title' | t"
        >
          @for (f of quickFilters; track f.value) {
            <button
              type="button"
              class="h-9 rounded-pill border px-3 text-label focus-ring"
              [class]="
                quick() === f.value
                  ? 'border-brand bg-brand-subtle text-brand'
                  : 'border-line bg-surface text-ink-muted hover:bg-surface-raised'
              "
              [attr.aria-pressed]="quick() === f.value"
              (click)="toggleQuick(f.value)"
            >
              {{ f.label | t }}
            </button>
          }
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
                <span class="text-caption text-ink-muted">{{
                  format(envelope.lastActivityAt)
                }}</span>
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
            </tr>
          </thead>
          <tbody>
            @if (envelopes.isPending()) {
              @for (row of skeletonRows; track row) {
                <tr class="border-t border-line">
                  <td class="px-4 py-3" colspan="4">
                    <div class="h-5 w-full animate-pulse rounded-sm bg-surface-sunken"></div>
                  </td>
                </tr>
              }
            } @else if (envelopes.isError()) {
              <tr class="border-t border-line">
                <td class="px-4 py-12 text-center" colspan="4" role="alert">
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
                  <td class="px-4 py-3 text-ink-muted">{{ format(envelope.lastActivityAt) }}</td>
                </tr>
              } @empty {
                <tr class="border-t border-line">
                  <td class="px-4 py-12 text-center text-ink-muted" colspan="4">
                    {{ 'envelopes.empty' | t }}
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>

      @if (pageCount() > 1) {
        <nav class="flex items-center justify-end gap-2 text-body-sm">
          <button
            stButton
            variant="secondary"
            size="sm"
            type="button"
            [disabled]="page() === 1"
            (click)="page.set(page() - 1)"
          >
            ‹
          </button>
          <span class="text-ink-muted">{{ page() }} / {{ pageCount() }}</span>
          <button
            stButton
            variant="secondary"
            size="sm"
            type="button"
            [disabled]="page() >= pageCount()"
            (click)="page.set(page() + 1)"
          >
            ›
          </button>
        </nav>
      }
    </div>
  `,
})
export class EnvelopeListPage {
  protected readonly quickFilters = QUICK_FILTERS;
  protected readonly skeletonRows = [1, 2, 3];
  /** `?vista=`: the sidebar's envelope views (FR-03-061). */
  readonly vista = input<string | undefined>();
  protected readonly quick = computed(() => quickFilterForView(this.vista()));
  protected readonly heading = computed<MessageKey>(
    () => QUICK_FILTERS.find((f) => f.value === this.quick())?.label ?? 'envelopes.title',
  );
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

  /** Rows whose status just changed under the member's eyes (live updates). */
  protected readonly flashing = signal<ReadonlySet<string>>(new Set());
  private readonly seen = new Map<string, string>();

  constructor() {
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
  protected readonly pageCount = computed(() =>
    Math.ceil((this.envelopes.data()?.envelopes.total ?? 0) / ENVELOPE_LIST_PAGE_SIZE),
  );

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

  protected toggleQuick(value: EnvelopeQuickFilter): void {
    const next = this.quick() === value ? null : value;
    this.page.set(1);
    void this.router.navigate([], {
      queryParams: { vista: viewForQuickFilter(next) },
      queryParamsHandling: 'merge',
    });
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
