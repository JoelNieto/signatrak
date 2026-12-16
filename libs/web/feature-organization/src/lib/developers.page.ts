import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import {
  describeError,
  DevelopersAdmin,
  MemberSession,
  OrganizationAdmin,
  type ApiKeyMode,
  type ApiKeysQuery,
  type ApiScope,
  type ErrorMessage,
  type IntegrationEventsQuery,
  type MemberRole,
  type MembersQuery,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  TranslatePipe,
} from '@signatrak/web/ui';
import { RouterLink } from '@angular/router';
import { DevelopersWebhooks } from './developers-webhooks';
import { API_KEY_NAME_MAX, canManageMembers } from '@signatrak/shared/domain';
import { formatDateTime, translate, type MessageKey } from '@signatrak/shared/i18n';

type ApiKey = ApiKeysQuery['apiKeys'][number];
type IntegrationEvent = IntegrationEventsQuery['integrationEvents'][number];
type Member = MembersQuery['members'][number];
type Dialog =
  | { kind: 'create' }
  | { kind: 'secret'; secret: string }
  | { kind: 'rename'; key: ApiKey }
  | { kind: 'sendAs'; key: ApiKey }
  | { kind: 'revoke'; key: ApiKey }
  | null;

/** GraphQL enum values for the four scopes (D3), in the order the spec lists them. */
const SCOPES: { value: ApiScope; label: MessageKey; hint: MessageKey }[] = [
  {
    value: 'templates_read',
    label: 'developers.scope.templatesRead',
    hint: 'developers.scope.templatesReadHint',
  },
  {
    value: 'envelopes_read',
    label: 'developers.scope.envelopesRead',
    hint: 'developers.scope.envelopesReadHint',
  },
  {
    value: 'envelopes_write',
    label: 'developers.scope.envelopesWrite',
    hint: 'developers.scope.envelopesWriteHint',
  },
  {
    value: 'webhooks_manage',
    label: 'developers.scope.webhooksManage',
    hint: 'developers.scope.webhooksManageHint',
  },
];

/**
 * "Desarrolladores" at /organizacion/desarrolladores (FR-08-001 to FR-08-007,
 * FR-08-040 to FR-08-046, BR-08-08): API keys, webhooks and the log of changes. Owner and Admins only;
 * the server checks every action again.
 */
@Component({
  selector: 'st-developers-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    DevelopersWebhooks,
    DialogComponent,
    IconComponent,
    InputDirective,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    RouterLink,
    TranslatePipe,
  ],
  template: `
    <div class="page flex max-w-4xl flex-col gap-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex max-w-2xl flex-col gap-1">
          <h1 class="text-heading-lg">{{ 'developers.title' | t }}</h1>
          <p class="text-body text-ink-muted">{{ 'developers.intro' | t }}</p>
          <!-- FR-08-073 -->
          <a
            routerLink="/docs"
            class="focus-ring w-fit rounded-sm text-body text-brand underline"
            data-docs-link
          >
            {{ 'developers.docsLink' | t }}
          </a>
        </div>
        @if (manager()) {
          <button stButton type="button" (click)="open({ kind: 'create' })" data-create-key>
            {{ 'developers.keys.create' | t }}
          </button>
        }
      </div>

      @if (!manager()) {
        <p class="text-body text-ink-muted" role="status">{{ 'developers.adminsOnly' | t }}</p>
      } @else {
        @if (problem(); as p) {
          <p class="text-body-sm text-danger" role="alert">{{ p.key | t: p.params }}</p>
        }

        <section class="flex flex-col gap-3" aria-labelledby="st-dev-keys">
          <h2 class="text-heading-md" id="st-dev-keys">{{ 'developers.keys.title' | t }}</h2>
          <ul class="divide-y divide-line rounded-lg border border-line bg-surface" data-api-keys>
            @for (k of keys(); track k.id) {
              <li
                class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-4 py-3"
                [class.opacity-60]="!!k.revokedAt"
              >
                <div class="flex min-w-0 flex-col gap-1">
                  <p class="flex flex-wrap items-center gap-2">
                    <span class="truncate text-label">{{ k.name }}</span>
                    <span
                      class="rounded-full px-2 py-0.5 text-caption"
                      [class.bg-warning-subtle]="k.mode === 'test'"
                      [class.bg-brand-subtle]="k.mode === 'live'"
                      data-mode
                    >
                      {{ modeLabel(k.mode) }}
                    </span>
                    @if (k.revokedAt) {
                      <span class="text-caption text-ink-muted">
                        {{ 'developers.keys.revokedOn' | t: { fecha: when(k.revokedAt) } }}
                      </span>
                    }
                  </p>
                  <p class="font-mono text-body-sm text-ink-muted">
                    stk_{{ k.mode }}_{{ k.prefix }}_…
                  </p>
                  <p class="text-caption text-ink-muted">{{ scopeList(k.scopes) }}</p>
                  <p class="text-caption text-ink-muted">
                    {{ 'developers.keys.sendAs' | t: { nombre: k.sendAs.name } }}
                    @if (!k.sendAs.active && !k.revokedAt) {
                      <span class="text-danger" data-inactive>
                        · {{ 'developers.keys.sendAsInactive' | t }}
                      </span>
                    }
                  </p>
                  <p class="text-caption text-ink-muted">
                    {{
                      'developers.keys.created'
                        | t: { nombre: k.createdBy.name, fecha: when(k.createdAt) }
                    }}
                    ·
                    @if (k.lastUsedAt) {
                      {{ 'developers.keys.lastUsed' | t: { fecha: when(k.lastUsedAt) } }}
                    } @else {
                      {{ 'developers.keys.neverUsed' | t }}
                    }
                  </p>
                </div>
                @if (!k.revokedAt) {
                  <st-menu
                    [label]="'developers.keys.actions' | t: { nombre: k.name }"
                    placement="below-end"
                    panelClass="w-56"
                  >
                    <button
                      stMenuTrigger
                      type="button"
                      class="grid size-9 place-items-center rounded-md text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
                      [attr.aria-label]="'developers.keys.actions' | t: { nombre: k.name }"
                      data-key-actions
                    >
                      <st-icon name="more" />
                    </button>
                    <button stMenuItem type="button" (click)="open({ kind: 'rename', key: k })">
                      {{ 'developers.keys.rename' | t }}
                    </button>
                    <button stMenuItem type="button" (click)="open({ kind: 'sendAs', key: k })">
                      {{ 'developers.keys.changeSendAs' | t }}
                    </button>
                    <button
                      stMenuItem
                      tone="danger"
                      type="button"
                      (click)="open({ kind: 'revoke', key: k })"
                    >
                      {{ 'developers.keys.revoke' | t }}
                    </button>
                  </st-menu>
                }
              </li>
            } @empty {
              <li class="p-4 text-body-sm text-ink-muted">{{ 'developers.keys.none' | t }}</li>
            }
          </ul>
        </section>

        <st-developers-webhooks (changed)="reloadLog()" />

        <section class="flex flex-col gap-3" aria-labelledby="st-dev-log">
          <h2 class="text-heading-md" id="st-dev-log">{{ 'developers.log.title' | t }}</h2>
          <ul class="divide-y divide-line rounded-lg border border-line bg-surface" data-events>
            @for (e of events(); track e.id) {
              <li class="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2">
                <span class="text-body-sm">{{ describe(e) }}</span>
                <span class="text-caption text-ink-muted">
                  {{ when(e.occurredAt) }}
                  @if (e.ip) {
                    · {{ e.ip }}
                  }
                </span>
              </li>
            } @empty {
              <li class="p-4 text-body-sm text-ink-muted">{{ 'developers.log.none' | t }}</li>
            }
          </ul>
        </section>
      }
    </div>

    <st-dialog
      [open]="dialog()?.kind === 'create'"
      [heading]="'developers.create.title' | t"
      (closed)="closed('create')"
    >
      <form class="flex flex-col gap-4" (submit)="create($event)" novalidate>
        <div class="flex flex-col gap-1">
          <label for="st-key-name" class="text-label">{{ 'developers.create.name' | t }}</label>
          <input
            stInput
            id="st-key-name"
            name="name"
            [attr.maxlength]="nameMax"
            aria-describedby="st-key-name-hint"
          />
          <p id="st-key-name-hint" class="text-caption text-ink-muted">
            {{ 'developers.create.nameHint' | t }}
          </p>
        </div>
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-label">{{ 'developers.create.mode' | t }}</legend>
          <label class="flex items-start gap-2 text-body">
            <input type="radio" name="mode" value="test" class="mt-1 size-4 focus-ring" checked />
            <span>
              {{ 'developers.mode.test' | t }}
              <span class="block text-caption text-ink-muted">{{
                'developers.create.testHint' | t
              }}</span>
            </span>
          </label>
          <label class="flex items-start gap-2 text-body">
            <input type="radio" name="mode" value="live" class="mt-1 size-4 focus-ring" />
            <span>
              {{ 'developers.mode.live' | t }}
              <span class="block text-caption text-ink-muted">{{
                'developers.create.liveHint' | t
              }}</span>
            </span>
          </label>
        </fieldset>
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-label">{{ 'developers.create.scopes' | t }}</legend>
          @for (s of scopes; track s.value) {
            <label class="flex items-start gap-2 text-body">
              <input
                type="checkbox"
                name="scopes"
                class="mt-1 size-4 focus-ring"
                [value]="s.value"
              />
              <span>
                {{ s.label | t }}
                <span class="block text-caption text-ink-muted">{{ s.hint | t }}</span>
              </span>
            </label>
          }
        </fieldset>
        <div class="flex flex-col gap-1">
          <label for="st-key-sender" class="text-label">{{ 'developers.create.sendAs' | t }}</label>
          <select
            stInput
            id="st-key-sender"
            name="sendAsUserId"
            aria-describedby="st-key-sender-hint"
          >
            @for (m of members(); track m.userId) {
              <option [value]="m.userId" [selected]="m.userId === selfId()">
                {{ m.name }} ({{ m.email }})
              </option>
            }
          </select>
          <p id="st-key-sender-hint" class="text-caption text-ink-muted">
            {{ 'developers.create.sendAsHint' | t }}
          </p>
        </div>
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (dialogProblem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <div class="flex justify-end gap-2">
          <button stButton variant="quiet" type="button" (click)="close()">
            {{ 'org.cancel' | t }}
          </button>
          <button stButton type="submit" [loading]="busy()">
            {{ 'developers.create.submit' | t }}
          </button>
        </div>
      </form>
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'secret'"
      [heading]="'developers.secret.title' | t"
      (closed)="closed('secret')"
    >
      <div class="flex flex-col gap-3">
        <p class="rounded-md bg-warning-subtle p-3 text-body-sm" role="status">
          {{ 'developers.secret.once' | t }}
        </p>
        <label for="st-key-secret" class="text-label">{{ 'developers.secret.label' | t }}</label>
        <textarea
          stInput
          id="st-key-secret"
          rows="2"
          class="resize-none break-all font-mono text-body-sm"
          readonly
          [value]="secret()"
          (focus)="selectAll($event)"
          data-secret
        ></textarea>
        <p class="min-h-5 text-body-sm" role="status">
          @if (copied()) {
            {{ 'developers.secret.copied' | t }}
          }
        </p>
        <div class="flex justify-end gap-2">
          <button stButton variant="secondary" type="button" (click)="copy()">
            {{ 'developers.secret.copy' | t }}
          </button>
          <button stButton type="button" (click)="close()">
            {{ 'developers.secret.done' | t }}
          </button>
        </div>
      </div>
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'rename'"
      [heading]="'developers.rename.title' | t"
      (closed)="closed('rename')"
    >
      <form class="flex flex-col gap-3" (submit)="rename($event)" novalidate>
        <label for="st-key-rename" class="text-label">{{ 'developers.create.name' | t }}</label>
        <input
          stInput
          id="st-key-rename"
          name="name"
          [attr.maxlength]="nameMax"
          [value]="target()?.name ?? ''"
        />
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (dialogProblem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <div class="flex justify-end gap-2">
          <button stButton variant="quiet" type="button" (click)="close()">
            {{ 'org.cancel' | t }}
          </button>
          <button stButton type="submit" [loading]="busy()">{{ 'developers.save' | t }}</button>
        </div>
      </form>
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'sendAs'"
      [heading]="'developers.keys.changeSendAs' | t"
      (closed)="closed('sendAs')"
    >
      <form class="flex flex-col gap-3" (submit)="changeSendAs($event)" novalidate>
        <label for="st-key-sendas" class="text-label">{{ 'developers.create.sendAs' | t }}</label>
        <select stInput id="st-key-sendas" name="userId">
          @for (m of members(); track m.userId) {
            <option [value]="m.userId" [selected]="m.userId === target()?.sendAs?.userId">
              {{ m.name }} ({{ m.email }})
            </option>
          }
        </select>
        <p class="text-caption text-ink-muted">{{ 'developers.create.sendAsHint' | t }}</p>
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (dialogProblem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <div class="flex justify-end gap-2">
          <button stButton variant="quiet" type="button" (click)="close()">
            {{ 'org.cancel' | t }}
          </button>
          <button stButton type="submit" [loading]="busy()">{{ 'developers.save' | t }}</button>
        </div>
      </form>
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'revoke'"
      [heading]="'developers.revoke.title' | t"
      (closed)="closed('revoke')"
    >
      <p class="text-body">
        {{ 'developers.revoke.confirm' | t: { nombre: target()?.name ?? '' } }}
      </p>
      <p class="min-h-5 text-body-sm text-danger" role="alert">
        @if (dialogProblem(); as p) {
          {{ p.key | t: p.params }}
        }
      </p>
      <div class="flex justify-end gap-2">
        <button stButton variant="quiet" type="button" (click)="close()">
          {{ 'org.cancel' | t }}
        </button>
        <button stButton variant="danger" type="button" [loading]="busy()" (click)="revoke()">
          {{ 'developers.keys.revoke' | t }}
        </button>
      </div>
    </st-dialog>
  `,
})
export class DevelopersPage implements OnInit {
  private readonly developers = inject(DevelopersAdmin);
  private readonly organization = inject(OrganizationAdmin);
  private readonly session = inject(MemberSession);

  protected readonly scopes = SCOPES;
  protected readonly nameMax = API_KEY_NAME_MAX;

  protected readonly keys = signal<ApiKey[]>([]);
  protected readonly events = signal<IntegrationEvent[]>([]);
  protected readonly members = signal<Member[]>([]);
  protected readonly dialog = signal<Dialog>(null);
  protected readonly busy = signal(false);
  protected readonly copied = signal(false);
  protected readonly problem = signal<ErrorMessage | null>(null);
  protected readonly dialogProblem = signal<ErrorMessage | null>(null);

  protected readonly selfId = computed(() => this.session.member()?.id ?? null);
  protected readonly manager = computed(() => {
    const m = this.session.member();
    const role = m?.organizations.find((o) => o.id === m.activeOrganizationId)?.role;
    return !!role && canManageMembers(role as MemberRole);
  });
  protected readonly target = computed(() => {
    const d = this.dialog();
    return d && (d.kind === 'rename' || d.kind === 'sendAs' || d.kind === 'revoke') ? d.key : null;
  });
  protected readonly secret = computed(() => {
    const d = this.dialog();
    return d?.kind === 'secret' ? d.secret : '';
  });

  async ngOnInit(): Promise<void> {
    if (!this.manager()) return;
    await this.load();
    try {
      this.members.set(await this.organization.members());
    } catch (error) {
      this.problem.set(describeError(error));
    }
  }

  protected modeLabel(mode: ApiKeyMode): string {
    return translate(mode === 'test' ? 'developers.mode.test' : 'developers.mode.live');
  }

  protected scopeList(scopes: readonly ApiScope[]): string {
    return SCOPES.filter((s) => scopes.includes(s.value))
      .map((s) => translate(s.label))
      .join(' · ');
  }

  protected when(value: unknown): string {
    return formatDateTime(new Date(value as string));
  }

  /** BR-08-08: one line per change, "Ana creó la clave «RR. HH.»". */
  protected describe(e: IntegrationEvent): string {
    const key = `developers.log.${e.type.replace('.', '_')}` as MessageKey;
    return translate(key, {
      nombre: e.actorName ?? translate('developers.log.system'),
      sujeto: e.subject ?? '',
    });
  }

  protected open(dialog: NonNullable<Dialog>): void {
    this.dialogProblem.set(null);
    this.copied.set(false);
    this.dialog.set(dialog);
  }

  protected close(): void {
    this.dialog.set(null);
  }

  /** A dialog that closes itself (Esc, or after another opened in its place) only clears its own state. */
  protected closed(kind: NonNullable<Dialog>['kind']): void {
    if (this.dialog()?.kind === kind) this.dialog.set(null);
  }

  protected selectAll(event: Event): void {
    (event.target as HTMLTextAreaElement).select();
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.secret());
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }

  /** FR-08-001, FR-08-002 */
  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const name = String(data.get('name') ?? '').trim();
    const scopes = data.getAll('scopes').map(String) as ApiScope[];
    if (!name) {
      this.dialogProblem.set({ key: 'error.apiKeyNameInvalid', params: { max: this.nameMax } });
      return;
    }
    if (scopes.length === 0) {
      this.dialogProblem.set({ key: 'error.apiKeyScopesRequired', params: {} });
      return;
    }
    await this.run(async () => {
      const created = await this.developers.createKey({
        name,
        mode: String(data.get('mode') ?? 'test') as ApiKeyMode,
        scopes,
        sendAsUserId: String(data.get('sendAsUserId') ?? '') || null,
      });
      (event.target as HTMLFormElement).reset();
      this.open({ kind: 'secret', secret: created.secret });
      await this.load();
    }, true);
  }

  protected async rename(event: Event): Promise<void> {
    event.preventDefault();
    const key = this.target();
    if (!key) return;
    const name = String(new FormData(event.target as HTMLFormElement).get('name') ?? '');
    await this.run(async () => {
      await this.developers.renameKey(key.id, name);
      this.close();
      await this.load();
    }, true);
  }

  protected async changeSendAs(event: Event): Promise<void> {
    event.preventDefault();
    const key = this.target();
    if (!key) return;
    const userId = String(new FormData(event.target as HTMLFormElement).get('userId') ?? '');
    await this.run(async () => {
      await this.developers.changeSendAs(key.id, userId);
      this.close();
      await this.load();
    }, true);
  }

  /** FR-08-004 */
  protected async revoke(): Promise<void> {
    const key = this.target();
    if (!key) return;
    await this.run(async () => {
      await this.developers.revokeKey(key.id);
      this.close();
      await this.load();
    }, true);
  }

  protected async reloadLog(): Promise<void> {
    try {
      this.events.set(await this.developers.events());
    } catch (error) {
      this.problem.set(describeError(error));
    }
  }

  private async load(): Promise<void> {
    try {
      const [keys, events] = await Promise.all([
        this.developers.apiKeys(),
        this.developers.events(),
      ]);
      this.keys.set(keys);
      this.events.set(events);
    } catch (error) {
      this.problem.set(describeError(error));
    }
  }

  private async run(action: () => Promise<void>, inDialog = false): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    this.dialogProblem.set(null);
    try {
      await action();
    } catch (error) {
      (inDialog ? this.dialogProblem : this.problem).set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
