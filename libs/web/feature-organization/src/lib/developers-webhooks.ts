import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  describeError,
  DevelopersAdmin,
  type ApiKeyMode,
  type ErrorMessage,
  type WebhookDeliveriesQuery,
  type WebhooksQuery,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  ToastService,
  TranslatePipe,
} from '@signatrak/web/ui';
import {
  WEBHOOK_DESCRIPTION_MAX,
  WEBHOOK_EVENTS,
  WEBHOOK_URL_MAX,
  type WebhookEvent,
} from '@signatrak/shared/domain';
import { formatDateTime, translate, type MessageKey } from '@signatrak/shared/i18n';

type Webhook = WebhooksQuery['webhooks'][number];
type Delivery = WebhookDeliveriesQuery['webhookDeliveries']['items'][number];
type Dialog =
  | { kind: 'form'; webhook: Webhook | null }
  | { kind: 'secret'; secret: string }
  | { kind: 'rotate'; webhook: Webhook }
  | { kind: 'delete'; webhook: Webhook }
  | null;

interface DeliveryLog {
  webhookId: string;
  items: Delivery[];
  nextCursor: string | null;
  loading: boolean;
}

const eventHint = (e: WebhookEvent) =>
  `developers.webhooks.event.${e.replace('.', '_')}` as MessageKey;

/**
 * FR-08-040, FR-08-041, FR-08-045, FR-08-046: the Webhooks section of
 * Organización > Desarrolladores. Owner and Admins only; the server checks
 * every action again. `changed` lets the page reload its change log.
 */
@Component({
  selector: 'st-developers-webhooks',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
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
    <section class="flex flex-col gap-3" aria-labelledby="st-dev-webhooks">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex max-w-2xl flex-col gap-1">
          <h2 class="text-heading-md" id="st-dev-webhooks">
            {{ 'developers.webhooks.title' | t }}
          </h2>
          <p class="text-body-sm text-ink-muted">
            {{ 'developers.webhooks.intro' | t }}
            <a routerLink="/docs/webhooks" class="focus-ring rounded-sm text-brand underline">{{
              'developers.webhooks.guideLink' | t
            }}</a>
          </p>
        </div>
        <button
          stButton
          variant="secondary"
          type="button"
          [disabled]="webhooks().length >= max"
          (click)="open({ kind: 'form', webhook: null })"
          data-create-webhook
        >
          {{ 'developers.webhooks.create' | t }}
        </button>
      </div>

      @if (problem(); as p) {
        <p class="text-body-sm text-danger" role="alert">{{ p.key | t: p.params }}</p>
      }

      <ul class="divide-y divide-line rounded-lg border border-line bg-surface" data-webhooks>
        @for (w of webhooks(); track w.id) {
          <li class="flex flex-col gap-3 px-4 py-3" data-webhook>
            <div class="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
              <div class="flex min-w-0 flex-col gap-1">
                <p class="flex flex-wrap items-center gap-2">
                  <span class="truncate font-mono text-body-sm" data-webhook-url>{{ w.url }}</span>
                  <span
                    class="rounded-full px-2 py-0.5 text-caption"
                    [class.bg-success-subtle]="w.status === 'active'"
                    [class.bg-danger-subtle]="w.status !== 'active'"
                    data-webhook-status
                  >
                    {{
                      (w.status === 'active'
                        ? 'developers.webhooks.status.active'
                        : 'developers.webhooks.status.disabled'
                      ) | t
                    }}
                  </span>
                </p>
                @if (w.description) {
                  <p class="text-body-sm">{{ w.description }}</p>
                }
                <p class="text-caption text-ink-muted">
                  {{ eventList(w) }} · {{ modeList(w.modes) }}
                </p>
                <p class="text-caption text-ink-muted">
                  @if (w.failingSince && w.status === 'active') {
                    <span class="text-danger">{{
                      'developers.webhooks.failingSince' | t: { fecha: when(w.failingSince) }
                    }}</span>
                    ·
                  }
                  @if (w.lastSuccessAt) {
                    {{ 'developers.webhooks.lastSuccess' | t: { fecha: when(w.lastSuccessAt) } }}
                  } @else {
                    {{ 'developers.webhooks.neverDelivered' | t }}
                  }
                </p>
                @if (w.previousSecretExpiresAt) {
                  <p class="text-caption text-ink-muted">
                    {{
                      'developers.webhooks.previousSecret'
                        | t: { fecha: when(w.previousSecretExpiresAt) }
                    }}
                  </p>
                }
              </div>
              <st-menu
                [label]="'developers.webhooks.actions' | t: { url: w.url }"
                placement="below-end"
                panelClass="w-56"
              >
                <button
                  stMenuTrigger
                  type="button"
                  class="grid size-9 place-items-center rounded-md text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
                  [attr.aria-label]="'developers.webhooks.actions' | t: { url: w.url }"
                  data-webhook-actions
                >
                  <st-icon name="more" />
                </button>
                <button stMenuItem type="button" (click)="open({ kind: 'form', webhook: w })">
                  {{ 'developers.webhooks.edit' | t }}
                </button>
                <button stMenuItem type="button" (click)="test(w)" data-webhook-test>
                  {{ 'developers.webhooks.test' | t }}
                </button>
                <button stMenuItem type="button" (click)="setActive(w, w.status !== 'active')">
                  {{
                    (w.status === 'active'
                      ? 'developers.webhooks.pause'
                      : 'developers.webhooks.resume'
                    ) | t
                  }}
                </button>
                <button stMenuItem type="button" (click)="open({ kind: 'rotate', webhook: w })">
                  {{ 'developers.webhooks.rotate' | t }}
                </button>
                <button
                  stMenuItem
                  tone="danger"
                  type="button"
                  (click)="open({ kind: 'delete', webhook: w })"
                >
                  {{ 'developers.webhooks.delete' | t }}
                </button>
              </st-menu>
            </div>

            <div>
              <button
                stButton
                variant="quiet"
                size="sm"
                type="button"
                [attr.aria-expanded]="log()?.webhookId === w.id"
                (click)="toggleLog(w)"
                data-webhook-deliveries
              >
                {{
                  (log()?.webhookId === w.id
                    ? 'developers.webhooks.hideDeliveries'
                    : 'developers.webhooks.deliveries'
                  ) | t
                }}
              </button>
            </div>

            @if (log(); as l) {
              @if (l.webhookId === w.id) {
                <ul class="divide-y divide-line rounded-md border border-line" data-delivery-log>
                  @for (d of l.items; track d.id) {
                    <li class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div class="flex min-w-0 flex-col gap-0.5">
                        <p class="flex flex-wrap items-center gap-2 text-body-sm">
                          <span class="font-mono">{{ d.type }}</span>
                          <span
                            class="rounded-full px-2 py-0.5 text-caption"
                            [class.bg-success-subtle]="d.status === 'delivered'"
                            [class.bg-danger-subtle]="d.status === 'failed'"
                            [class.bg-warning-subtle]="d.status === 'pending'"
                            [class.bg-surface-sunken]="d.status === 'canceled'"
                            data-delivery-status
                            >{{ deliveryStatus(d) }}</span
                          >
                          @if (!d.livemode) {
                            <span class="text-caption text-ink-muted">{{
                              'developers.mode.test' | t
                            }}</span>
                          }
                        </p>
                        <p class="text-caption text-ink-muted">
                          {{ when(d.createdAt) }} · {{ deliveryDetail(d) }}
                        </p>
                      </div>
                      <button
                        stButton
                        variant="quiet"
                        size="sm"
                        type="button"
                        [disabled]="busy()"
                        (click)="replay(w, d)"
                        data-replay
                      >
                        {{ 'developers.webhooks.deliveries.replay' | t }}
                      </button>
                    </li>
                  } @empty {
                    <li class="p-3 text-body-sm text-ink-muted">
                      {{
                        (l.loading
                          ? 'notifications.loading'
                          : 'developers.webhooks.deliveries.none'
                        ) | t
                      }}
                    </li>
                  }
                  @if (l.nextCursor) {
                    <li class="p-2">
                      <button
                        stButton
                        variant="quiet"
                        size="sm"
                        type="button"
                        [loading]="l.loading"
                        (click)="more()"
                      >
                        {{ 'developers.webhooks.deliveries.more' | t }}
                      </button>
                    </li>
                  }
                </ul>
              }
            }
          </li>
        } @empty {
          <li class="p-4 text-body-sm text-ink-muted">{{ 'developers.webhooks.none' | t }}</li>
        }
      </ul>
    </section>

    <st-dialog
      [open]="dialog()?.kind === 'form'"
      [heading]="
        (editing() ? 'developers.webhooks.form.editTitle' : 'developers.webhooks.form.createTitle')
          | t
      "
      size="wide"
      (closed)="closed('form')"
    >
      @if (dialog()?.kind === 'form') {
        <form class="flex flex-col gap-4" (submit)="save($event)" novalidate data-webhook-form>
          <div class="flex flex-col gap-1">
            <label for="st-hook-url" class="text-label">{{
              'developers.webhooks.form.url' | t
            }}</label>
            <input
              stInput
              id="st-hook-url"
              name="url"
              type="url"
              inputmode="url"
              autocomplete="off"
              [attr.maxlength]="urlMax"
              [value]="editing()?.url ?? ''"
              aria-describedby="st-hook-url-hint"
            />
            <p id="st-hook-url-hint" class="text-caption text-ink-muted">
              {{ 'developers.webhooks.form.urlHint' | t }}
            </p>
          </div>
          <div class="flex flex-col gap-1">
            <label for="st-hook-description" class="text-label">{{
              'developers.webhooks.form.description' | t
            }}</label>
            <input
              stInput
              id="st-hook-description"
              name="description"
              [attr.maxlength]="descriptionMax"
              [value]="editing()?.description ?? ''"
            />
          </div>
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-1 text-label">{{ 'developers.webhooks.form.events' | t }}</legend>
            <label class="flex items-start gap-2 text-body">
              <input
                type="checkbox"
                class="mt-1 size-4 focus-ring"
                [checked]="allEvents()"
                (change)="allEvents.set($any($event.target).checked)"
                data-all-events
              />
              <span>
                {{ 'developers.webhooks.allEvents' | t }}
                <span class="block text-caption text-ink-muted">{{
                  'developers.webhooks.form.allEventsHint' | t
                }}</span>
              </span>
            </label>
            @if (!allEvents()) {
              <div class="grid gap-2 pl-6 sm:grid-cols-2">
                @for (e of events; track e) {
                  <label class="flex items-start gap-2 text-body-sm">
                    <input
                      type="checkbox"
                      name="events"
                      class="mt-1 size-4 focus-ring"
                      [value]="e"
                      [checked]="editing()?.events?.includes(e) ?? false"
                    />
                    <span>
                      <span class="font-mono">{{ e }}</span>
                      <span class="block text-caption text-ink-muted">{{ hint(e) | t }}</span>
                    </span>
                  </label>
                }
              </div>
            }
          </fieldset>
          <fieldset class="flex flex-col gap-2">
            <legend class="mb-1 text-label">{{ 'developers.webhooks.form.modes' | t }}</legend>
            @for (m of modes; track m) {
              <label class="flex items-center gap-2 text-body">
                <input
                  type="checkbox"
                  name="modes"
                  class="size-4 focus-ring"
                  [value]="m"
                  [checked]="editing()?.modes?.includes(m) ?? true"
                />
                {{ modeLabel(m) }}
              </label>
            }
          </fieldset>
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
              {{ 'developers.webhooks.form.submit' | t }}
            </button>
          </div>
        </form>
      }
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'secret'"
      [heading]="'developers.webhooks.secret.title' | t"
      (closed)="closed('secret')"
    >
      <div class="flex flex-col gap-3">
        <p class="rounded-md bg-warning-subtle p-3 text-body-sm" role="status">
          {{ 'developers.webhooks.secret.once' | t }}
        </p>
        <label for="st-hook-secret" class="text-label">{{
          'developers.webhooks.secret.title' | t
        }}</label>
        <textarea
          stInput
          id="st-hook-secret"
          rows="2"
          class="resize-none break-all font-mono text-body-sm"
          readonly
          [value]="secret()"
          (focus)="selectAll($event)"
          data-webhook-secret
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
      [open]="dialog()?.kind === 'rotate'"
      [heading]="'developers.webhooks.rotate.title' | t"
      (closed)="closed('rotate')"
    >
      <p class="text-body">{{ 'developers.webhooks.rotate.confirm' | t }}</p>
      <p class="min-h-5 text-body-sm text-danger" role="alert">
        @if (dialogProblem(); as p) {
          {{ p.key | t: p.params }}
        }
      </p>
      <div class="flex justify-end gap-2">
        <button stButton variant="quiet" type="button" (click)="close()">
          {{ 'org.cancel' | t }}
        </button>
        <button stButton type="button" [loading]="busy()" (click)="rotate()">
          {{ 'developers.webhooks.rotate' | t }}
        </button>
      </div>
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'delete'"
      [heading]="'developers.webhooks.delete.title' | t"
      (closed)="closed('delete')"
    >
      <p class="break-words text-body">
        {{ 'developers.webhooks.delete.confirm' | t: { url: target()?.url ?? '' } }}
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
        <button stButton variant="danger" type="button" [loading]="busy()" (click)="remove()">
          {{ 'developers.webhooks.delete' | t }}
        </button>
      </div>
    </st-dialog>
  `,
})
export class DevelopersWebhooks implements OnInit {
  private readonly developers = inject(DevelopersAdmin);
  private readonly toasts = inject(ToastService);

  /** After any change, so the page can reload the change log (BR-08-08). */
  readonly changed = output<void>();

  protected readonly max = 10;
  protected readonly urlMax = WEBHOOK_URL_MAX;
  protected readonly descriptionMax = WEBHOOK_DESCRIPTION_MAX;
  protected readonly events = WEBHOOK_EVENTS;
  protected readonly modes: ApiKeyMode[] = ['test', 'live'];
  protected readonly hint = eventHint;

  protected readonly webhooks = signal<Webhook[]>([]);
  protected readonly log = signal<DeliveryLog | null>(null);
  protected readonly dialog = signal<Dialog>(null);
  protected readonly allEvents = signal(true);
  protected readonly busy = signal(false);
  protected readonly copied = signal(false);
  protected readonly problem = signal<ErrorMessage | null>(null);
  protected readonly dialogProblem = signal<ErrorMessage | null>(null);

  protected readonly editing = computed(() => {
    const d = this.dialog();
    return d?.kind === 'form' ? d.webhook : null;
  });
  protected readonly target = computed(() => {
    const d = this.dialog();
    return d?.kind === 'rotate' || d?.kind === 'delete' ? d.webhook : null;
  });
  protected readonly secret = computed(() => {
    const d = this.dialog();
    return d?.kind === 'secret' ? d.secret : '';
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected when(value: unknown): string {
    return formatDateTime(new Date(value as string));
  }

  protected modeLabel(mode: ApiKeyMode): string {
    return translate(mode === 'test' ? 'developers.mode.test' : 'developers.mode.live');
  }

  protected modeList(modes: readonly ApiKeyMode[]): string {
    return this.modes
      .filter((m) => modes.includes(m))
      .map((m) => this.modeLabel(m))
      .join(' · ');
  }

  protected eventList(w: Webhook): string {
    return w.events.length === 0 ? translate('developers.webhooks.allEvents') : w.events.join(', ');
  }

  protected deliveryStatus(d: Delivery): string {
    return translate(`developers.webhooks.deliveries.status.${d.status}` as MessageKey);
  }

  /** FR-08-046: status code, attempts and duration. */
  protected deliveryDetail(d: Delivery): string {
    const parts = [translate('developers.webhooks.deliveries.attempts', { n: d.attempts })];
    if (d.lastStatus !== null && d.lastStatus !== undefined) parts.push(`HTTP ${d.lastStatus}`);
    else if (d.lastError) parts.push(d.lastError);
    if (d.lastDurationMs !== null && d.lastDurationMs !== undefined)
      parts.push(`${d.lastDurationMs} ms`);
    if (d.status === 'pending' && d.nextAttemptAt) {
      parts.push(
        translate('developers.webhooks.deliveries.nextAttempt', {
          fecha: this.when(d.nextAttemptAt),
        }),
      );
    }
    return parts.join(' · ');
  }

  protected open(dialog: NonNullable<Dialog>): void {
    this.dialogProblem.set(null);
    this.copied.set(false);
    if (dialog.kind === 'form')
      this.allEvents.set(!dialog.webhook || dialog.webhook.events.length === 0);
    this.dialog.set(dialog);
  }

  protected close(): void {
    this.dialog.set(null);
  }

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

  /** FR-08-040: create or edit. A new one shows its secret once (FR-08-041). */
  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const input = {
      url: String(data.get('url') ?? '').trim(),
      description: String(data.get('description') ?? '').trim() || null,
      events: this.allEvents() ? [] : data.getAll('events').map(String),
      modes: data.getAll('modes').map(String) as ApiKeyMode[],
    };
    if (!this.allEvents() && input.events.length === 0) {
      this.dialogProblem.set({ key: 'developers.webhooks.form.eventsRequired', params: {} });
      return;
    }
    const current = this.editing();
    await this.run(async () => {
      if (current) {
        await this.developers.updateWebhook(current.id, input);
        this.close();
      } else {
        const created = await this.developers.createWebhook(input);
        this.open({ kind: 'secret', secret: created.secret });
      }
      await this.load();
    }, true);
  }

  /** FR-08-041 */
  protected async rotate(): Promise<void> {
    const w = this.target();
    if (!w) return;
    await this.run(async () => {
      const rotated = await this.developers.rotateWebhookSecret(w.id);
      this.open({ kind: 'secret', secret: rotated.secret });
      await this.load();
    }, true);
  }

  protected async remove(): Promise<void> {
    const w = this.target();
    if (!w) return;
    await this.run(async () => {
      await this.developers.deleteWebhook(w.id);
      if (this.log()?.webhookId === w.id) this.log.set(null);
      this.close();
      await this.load();
    }, true);
  }

  /** FR-08-045: re-enabling re-queues nothing. */
  protected async setActive(w: Webhook, active: boolean): Promise<void> {
    await this.run(async () => {
      await this.developers.setWebhookActive(w.id, active);
      await this.load();
    });
  }

  protected async test(w: Webhook): Promise<void> {
    await this.run(async () => {
      await this.developers.testWebhook(w.id);
      this.toasts.show(translate('developers.webhooks.testSent'));
      await this.openLog(w.id);
    });
  }

  /** FR-08-046 "Reenviar": same webhook-id and body. */
  protected async replay(w: Webhook, d: Delivery): Promise<void> {
    await this.run(async () => {
      await this.developers.replayDelivery(w.id, d.id);
      this.toasts.show(translate('developers.webhooks.deliveries.replayed'));
      await this.openLog(w.id);
    });
  }

  protected async toggleLog(w: Webhook): Promise<void> {
    if (this.log()?.webhookId === w.id) {
      this.log.set(null);
      return;
    }
    await this.openLog(w.id);
  }

  protected async more(): Promise<void> {
    const l = this.log();
    if (!l?.nextCursor) return;
    this.log.set({ ...l, loading: true });
    try {
      const page = await this.developers.deliveries(l.webhookId, l.nextCursor);
      this.log.set({
        webhookId: l.webhookId,
        items: [...l.items, ...page.items],
        nextCursor: page.nextCursor ?? null,
        loading: false,
      });
    } catch (error) {
      this.log.set({ ...l, loading: false });
      this.problem.set(describeError(error));
    }
  }

  private async openLog(webhookId: string): Promise<void> {
    this.log.set({ webhookId, items: [], nextCursor: null, loading: true });
    try {
      const page = await this.developers.deliveries(webhookId);
      this.log.set({
        webhookId,
        items: page.items,
        nextCursor: page.nextCursor ?? null,
        loading: false,
      });
    } catch (error) {
      this.log.set(null);
      this.problem.set(describeError(error));
    }
  }

  private async load(): Promise<void> {
    try {
      this.webhooks.set(await this.developers.webhooks());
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
      this.changed.emit();
    } catch (error) {
      (inDialog ? this.dialogProblem : this.problem).set(describeError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
