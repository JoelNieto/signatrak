import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injectable,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query';
import { canManageMembers } from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';
import {
  AccountSecurity,
  EnvelopeCommands,
  EnvelopeQueries,
  MemberSession,
  OrganizationAdmin,
  RecentEnvelopes,
  TemplateQueries,
} from '@signatrak/web/data-access';
import { IconComponent, TranslatePipe, type IconName } from '@signatrak/web/ui';
import { activeOrganization, activeRole } from './active-organization';
import { envelopeViewItems, navSections } from './nav-items';
import { rankEntries, type Rankable } from './palette-ranking';

type GroupId = 'recent' | 'goTo' | 'actions' | 'envelopes' | 'templates' | 'members';

interface Entry extends Rankable {
  id: string;
  group: GroupId;
  icon: IconName;
  hint?: string;
  run: () => unknown;
}

const GROUPS: { id: GroupId; label: MessageKey }[] = [
  { id: 'recent', label: 'palette.group.recent' },
  { id: 'goTo', label: 'palette.group.goTo' },
  { id: 'actions', label: 'palette.group.actions' },
  { id: 'envelopes', label: 'palette.group.envelopes' },
  { id: 'templates', label: 'palette.group.templates' },
  { id: 'members', label: 'palette.group.members' },
];

/** Server results per group; the server already matched them. */
const SERVER_LIMIT = 5;
/** Shorter queries would match nearly everything. */
const MIN_SERVER_QUERY = 2;

/** Opens and closes the palette (Ctrl K / ⌘K, or the search buttons). */
@Injectable({ providedIn: 'root' })
export class CommandPaletteState {
  readonly open = signal(false);
  toggle(): void {
    this.open.update((o) => !o);
  }
}

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. */
export function shortcutLabel(platform: string): string {
  return /mac|iphone|ipad/i.test(platform) ? '⌘K' : 'Ctrl K';
}

/**
 * Option C of the navigation audit: one search box to jump to a page, run an
 * action or open an envelope, template or member. WAI-ARIA combobox with a
 * grouped listbox: arrows move, Enter opens, Esc closes.
 */
@Component({
  selector: 'st-command-palette',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, TranslatePipe],
  host: { '(click)': 'closeOnBackdrop($event)' },
  template: `
    <dialog
      #dialog
      class="mx-auto mt-[12vh] w-[min(40rem,calc(100vw-1.5rem))] overflow-hidden rounded-lg border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-ink/40"
      [attr.aria-label]="'palette.label' | t"
      (close)="state.open.set(false)"
      data-palette
    >
      <div class="flex items-center gap-3 border-b border-line px-4">
        <st-icon name="search" class="text-ink-muted" />
        <input
          #input
          type="text"
          role="combobox"
          class="h-14 min-w-0 flex-1 bg-transparent text-body outline-none placeholder:text-ink-muted"
          autocomplete="off"
          spellcheck="false"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="st-palette-list"
          [attr.aria-activedescendant]="activeId()"
          [attr.aria-label]="'palette.label' | t"
          [placeholder]="'palette.placeholder' | t"
          [value]="query()"
          (input)="onInput($event)"
          (keydown)="onKeydown($event)"
          data-palette-input
        />
        <kbd
          class="hidden rounded-sm border border-line px-1.5 text-caption text-ink-muted sm:block"
          >Esc</kbd
        >
      </div>
      <ul
        id="st-palette-list"
        role="listbox"
        class="max-h-[min(28rem,60vh)] overflow-y-auto p-2"
        [attr.aria-label]="'palette.label' | t"
      >
        @for (group of groups(); track group.id) {
          <li role="presentation" class="pt-2 first:pt-0">
            <p
              class="px-3 pb-1 text-caption text-ink-muted uppercase"
              role="presentation"
              [id]="'st-palette-g-' + group.id"
            >
              {{ group.label | t }}
            </p>
            <ul role="group" [attr.aria-labelledby]="'st-palette-g-' + group.id">
              @for (entry of group.entries; track entry.id) {
                <!-- Focus stays in the input (aria-activedescendant); options are reachable by pointer too. -->
                <li
                  role="option"
                  tabindex="-1"
                  class="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 text-body-sm"
                  [class.bg-brand-subtle]="entry.id === active()?.id"
                  [class.text-brand]="entry.id === active()?.id"
                  [id]="'st-palette-' + entry.id"
                  [attr.aria-selected]="entry.id === active()?.id"
                  (mousemove)="activate(entry)"
                  (mousedown)="$event.preventDefault()"
                  (click)="choose(entry)"
                  (keydown.enter)="choose(entry)"
                  [attr.data-palette-entry]="entry.group"
                >
                  <st-icon [name]="entry.icon" />
                  <span class="min-w-0 flex-1 truncate">{{ entry.label }}</span>
                  @if (entry.hint) {
                    <span class="max-w-[45%] truncate text-caption text-ink-muted">{{
                      entry.hint
                    }}</span>
                  }
                </li>
              }
            </ul>
          </li>
        }
        @if (flat().length === 0) {
          <li role="presentation" class="px-3 py-8 text-center text-body-sm text-ink-muted">
            @if (searching()) {
              {{ 'palette.searching' | t }}
            } @else {
              {{ 'palette.empty' | t: { q: query() } }}
            }
          </li>
        }
      </ul>
      <p class="border-t border-line px-4 py-2 text-caption text-ink-muted max-sm:hidden">
        {{ 'palette.hint' | t }}
      </p>
      <p class="sr-only" aria-live="polite">{{ announcement() }}</p>
    </dialog>
  `,
})
export class CommandPalette {
  protected readonly state = inject(CommandPaletteState);
  private readonly router = inject(Router);
  private readonly session = inject(MemberSession);
  private readonly security = inject(AccountSecurity);
  private readonly envelopeQueries = inject(EnvelopeQueries);
  private readonly envelopeCommands = inject(EnvelopeCommands);
  private readonly templateQueries = inject(TemplateQueries);
  private readonly organizations = inject(OrganizationAdmin);
  private readonly recentEnvelopes = inject(RecentEnvelopes);
  private readonly injector = inject(Injector);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('input');

  protected readonly query = signal('');
  /** The query the server searches, 200 ms after the last keystroke. */
  private readonly serverQuery = signal('');
  private debounce: ReturnType<typeof setTimeout> | undefined;
  private readonly activeIndex = signal(0);

  private readonly member = this.session.member;
  private readonly manager = computed(() => {
    const role = activeRole(this.member());
    return !!role && canManageMembers(role);
  });
  private readonly searchable = computed(
    () => this.state.open() && this.serverQuery().length >= MIN_SERVER_QUERY,
  );

  private readonly envelopes = injectQuery(() => ({
    ...this.envelopeQueries.list({ search: this.serverQuery() }, 1),
    enabled: this.searchable(),
  }));
  private readonly templates = injectQuery(() => ({
    ...this.templateQueries.list({ search: this.serverQuery() }),
    enabled: this.searchable(),
  }));
  private readonly members = injectQuery(() => ({
    queryKey: ['palette', 'members', this.member()?.activeOrganizationId, this.serverQuery()],
    queryFn: () => this.organizations.members(this.serverQuery()),
    enabled: this.searchable() && this.manager(),
    staleTime: 30_000,
  }));

  protected readonly searching = computed(
    () =>
      this.query().trim().length >= MIN_SERVER_QUERY &&
      (this.query().trim() !== this.serverQuery() ||
        this.envelopes.isFetching() ||
        this.templates.isFetching()),
  );

  /** Ir a and Acciones: everything the member's role allows (FRD-02). */
  private readonly staticEntries = computed<Entry[]>(() => {
    const m = this.member();
    const sections = navSections(activeRole(m));
    // The envelope views stay reachable from the palette, right after Sobres (FR-03-061).
    sections[0] = {
      ...sections[0],
      items: [sections[0].items[0], ...envelopeViewItems(), ...sections[0].items.slice(1)],
    };
    const goTo: Entry[] = sections.flatMap((section) =>
      section.items.map((item) => ({
        id: `go-${item.id}`,
        group: 'goTo' as const,
        icon: item.icon,
        label: translate(item.label),
        keywords:
          section.id === 'envelopes'
            ? [translate('envelopes.title')]
            : section.label
              ? [translate(section.label)]
              : [],
        run: () => this.router.navigate([item.path], { queryParams: item.queryParams ?? {} }),
      })),
    );
    goTo.push({
      id: 'go-profile',
      group: 'goTo',
      icon: 'user',
      label: translate('shell.profile'),
      keywords: [translate('shell.security'), translate('shell.notificationPrefs')],
      run: () => this.router.navigateByUrl('/perfil'),
    });
    const actions: Entry[] = [
      {
        id: 'act-new',
        group: 'actions',
        icon: 'plus',
        label: translate('envelopes.new'),
        keywords: [translate('shell.newEnvelope.upload')],
        run: () => this.newEnvelope(),
      },
      {
        id: 'act-template',
        group: 'actions',
        icon: 'layout',
        label: translate('templates.newEnvelope.fromTemplate'),
        run: () => this.router.navigate(['/plantillas'], { queryParams: { elegir: 1 } }),
      },
    ];
    if (this.manager()) {
      actions.push({
        id: 'act-invite',
        group: 'actions',
        icon: 'users',
        label: translate('org.members.invite'),
        run: () =>
          this.router.navigate(['/organizacion/miembros'], { queryParams: { invitar: 1 } }),
      });
    }
    for (const o of m?.organizations ?? []) {
      if (o.id === m?.activeOrganizationId) continue;
      actions.push({
        id: `act-org-${o.id}`,
        group: 'actions',
        icon: 'chevrons-up-down',
        label: translate('palette.switchTo', { nombre: o.name }),
        keywords: [translate('shell.switchOrganization')],
        run: () => this.switchTo(o.id),
      });
    }
    actions.push({
      id: 'act-sign-out',
      group: 'actions',
      icon: 'log-out',
      label: translate('auth.signOut'),
      run: () => this.signOut(),
    });
    return [...goTo, ...actions];
  });

  private readonly recentEntries = computed<Entry[]>(() => {
    const orgId = activeOrganization(this.member())?.id;
    return (orgId ? this.recentEnvelopes.list(orgId) : []).map((e) => ({
      id: `recent-${e.id}`,
      group: 'recent' as const,
      icon: e.draft ? 'file' : 'inbox',
      label: e.title,
      run: () => this.router.navigate(e.draft ? ['/sobres', e.id, 'editar'] : ['/sobres', e.id]),
    }));
  });

  private readonly serverEntries = computed<Entry[]>(() => {
    if (!this.searchable()) return [];
    const envelopes = (this.envelopes.data()?.envelopes.items ?? [])
      .slice(0, SERVER_LIMIT)
      .map<Entry>((e) => ({
        id: `env-${e.id}`,
        group: 'envelopes',
        icon: e.status === 'draft' ? 'file' : 'inbox',
        label: e.title,
        hint: e.recipients.map((r) => r.name).join(', '),
        run: () =>
          this.router.navigate(
            e.status === 'draft' ? ['/sobres', e.id, 'editar'] : ['/sobres', e.id],
          ),
      }));
    const templates = (this.templates.data()?.templates ?? [])
      .slice(0, SERVER_LIMIT)
      .map<Entry>((t) => ({
        id: `tpl-${t.id}`,
        group: 'templates',
        icon: 'layout',
        label: t.name,
        hint: t.ownerName,
        run: () =>
          this.router.navigate(t.canEdit ? ['/plantillas', t.id, 'editar'] : ['/plantillas']),
      }));
    const members = this.manager()
      ? (this.members.data() ?? []).slice(0, SERVER_LIMIT).map<Entry>((m) => ({
          id: `mem-${m.userId}`,
          group: 'members',
          icon: 'user',
          label: m.name,
          hint: m.email,
          run: () => this.router.navigateByUrl('/organizacion/miembros'),
        }))
      : [];
    return [...envelopes, ...templates, ...members];
  });

  /** In display order: what the arrow keys move through. */
  protected readonly flat = computed<Entry[]>(() => {
    const q = this.query();
    const local = q.trim()
      ? rankEntries(q, this.staticEntries())
      : [...this.recentEntries(), ...this.staticEntries()];
    const all = [...local, ...this.serverEntries()];
    return GROUPS.flatMap((g) => all.filter((e) => e.group === g.id));
  });

  protected readonly groups = computed(() =>
    GROUPS.map((g) => ({ ...g, entries: this.flat().filter((e) => e.group === g.id) })).filter(
      (g) => g.entries.length > 0,
    ),
  );

  protected readonly active = computed(() => {
    const list = this.flat();
    return list.length ? list[Math.min(this.activeIndex(), list.length - 1)] : null;
  });
  protected readonly activeId = computed(() => {
    const a = this.active();
    return a ? `st-palette-${a.id}` : null;
  });
  protected readonly announcement = computed(() =>
    this.searching() ? '' : translate('palette.results', { n: this.flat().length }),
  );

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (this.state.open() && !el.open) {
        this.query.set('');
        this.serverQuery.set('');
        this.activeIndex.set(0);
        el.showModal();
        afterNextRender(() => this.input().nativeElement.focus(), { injector: this.injector });
      }
      if (!this.state.open() && el.open) el.close();
    });
  }

  protected onInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.query.set(value);
    this.activeIndex.set(0);
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.serverQuery.set(value.trim()), 200);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.flat().length;
    const move = (to: number) => {
      event.preventDefault();
      if (!count) return;
      this.activeIndex.set((to + count) % count);
      afterNextRender(
        () =>
          this.dialog()
            .nativeElement.querySelector(`#${CSS.escape(this.activeId() ?? '')}`)
            ?.scrollIntoView({ block: 'nearest' }),
        { injector: this.injector },
      );
    };
    const index = Math.min(this.activeIndex(), Math.max(count - 1, 0));
    switch (event.key) {
      case 'ArrowDown':
        return move(index + 1);
      case 'ArrowUp':
        return move(index - 1);
      case 'Home':
        return event.ctrlKey ? move(0) : undefined;
      case 'End':
        return event.ctrlKey ? move(count - 1) : undefined;
      case 'Enter': {
        event.preventDefault();
        const entry = this.active();
        if (entry) this.choose(entry);
        return;
      }
    }
  }

  protected activate(entry: Entry): void {
    const index = this.flat().indexOf(entry);
    if (index >= 0 && index !== this.activeIndex()) this.activeIndex.set(index);
  }

  protected choose(entry: Entry): void {
    this.state.open.set(false);
    void entry.run();
  }

  /** A click on the dimmed backdrop lands on the dialog element itself. */
  protected closeOnBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.state.open.set(false);
  }

  private async newEnvelope(): Promise<void> {
    try {
      const id = await this.envelopeCommands.createDraft();
      await this.router.navigate(['/sobres', id, 'editar']);
    } catch {
      // The list page shows why a draft could not be created.
      await this.router.navigateByUrl('/');
    }
  }

  private async switchTo(organizationId: string): Promise<void> {
    try {
      await this.security.switchOrganization(organizationId);
      location.assign('/');
    } catch {
      location.reload();
    }
  }

  private async signOut(): Promise<void> {
    await this.session.signOut();
    await this.router.navigateByUrl('/iniciar-sesion');
  }
}
