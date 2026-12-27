import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query';
import {
  describeError,
  EnvelopeCommands,
  EnvelopeLiveUpdates,
  MemberSigning,
  EnvelopeWorkspaceQueries,
  TemplateCommands,
  trackRecentEnvelope,
} from '@signatrak/web/data-access';
import {
  ButtonDirective,
  DialogComponent,
  IconComponent,
  InputDirective,
  MenuComponent,
  MenuItemDirective,
  MenuTriggerDirective,
  StatusBadge,
  ToastService,
  TranslatePipe,
} from '@signatrak/web/ui';
import { LIMITS, panamaDate } from '@signatrak/shared/domain';
import {
  formatDateTime,
  formatDateTimeUtc,
  isMessageKey,
  translate,
  type MessageKey,
} from '@signatrak/shared/i18n';
import type { WorkspaceRecipient } from '../editor/workspace';
import { envelopeMorphName } from '../motion/morph';

type SealedPart = 'documents' | 'certificate' | 'all';
type DialogKind = 'void' | 'extend' | 'correct' | 'delete' | 'template' | null;

/** Detalle del sobre (FR-03-050..058). */
@Component({
  selector: 'st-envelope-detail-page',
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
    StatusBadge,
    TranslatePipe,
  ],
  template: `
    <div class="page flex flex-col gap-8">
      @if (workspace.isPending()) {
        <p class="text-ink-muted" role="status">{{ 'editor.loading' | t }}</p>
      } @else if (workspace.isError()) {
        <div role="alert" class="flex flex-col items-start gap-3">
          <p class="text-danger">{{ loadError() }}</p>
          <a stButton variant="secondary" routerLink="/">{{ 'envelopes.title' | t }}</a>
        </div>
      } @else if (envelope(); as env) {
        <header class="flex flex-col gap-4">
          <a class="text-label text-brand focus-ring" routerLink="/"
            >‹ {{ 'envelopes.title' | t }}</a
          >
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="flex flex-col gap-2">
              <h1
                class="self-start text-heading-lg"
                style="view-transition-class: st-morph"
                [style.view-transition-name]="morphName(env.id)"
              >
                {{ env.title }}
              </h1>
              <div class="flex flex-wrap items-center gap-3 text-body-sm text-ink-muted">
                <st-status-badge [status]="env.status" />
                @if (env.sentAt) {
                  <span>{{ 'detail.sentOn' | t: { fecha: format(env.sentAt) } }}</span>
                }
                @if (env.expiresAt && (env.status === 'sent' || env.status === 'viewed')) {
                  <span>{{ 'detail.expires' | t: { fecha: format(env.expiresAt) } }}</span>
                }
                <!-- FR-05-043: plain text once the template is deleted. -->
                @if (env.sourceTemplateName) {
                  <span data-source-template>
                    {{ 'templates.createdFrom' | t }}
                    @if (env.sourceTemplateId) {
                      <a
                        class="text-brand underline focus-ring"
                        [routerLink]="['/plantillas', env.sourceTemplateId, 'editar']"
                        >{{ env.sourceTemplateName }}</a
                      >
                    } @else {
                      {{ env.sourceTemplateName }}
                    }
                  </span>
                }
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              @if (env.canSign) {
                <!-- FR-03-064: the member signs this envelope in the same ceremony (FR-04-004). -->
                <button stButton type="button" [loading]="busy()" (click)="sign()">
                  {{ 'action.sign' | t }}
                </button>
              }
              @if (can('edit')) {
                <a stButton [routerLink]="['/sobres', env.id, 'editar']">{{ 'action.edit' | t }}</a>
              }
              <!-- Audit: the occasional actions go in one "Más acciones" menu. -->
              @if (can('extendExpiry') || can('duplicate') || can('void') || can('delete')) {
                <st-menu
                  [label]="'envelopes.moreActions' | t"
                  placement="below-end"
                  panelClass="w-64"
                >
                  <button
                    stMenuTrigger
                    stButton
                    variant="secondary"
                    type="button"
                    [loading]="busy()"
                    data-more-actions
                  >
                    {{ 'envelopes.moreActions' | t }}
                    <st-icon name="chevron-down" />
                  </button>
                  @if (can('extendExpiry')) {
                    <button stMenuItem type="button" (click)="open('extend')">
                      <st-icon name="calendar" />
                      {{ 'action.extendExpiry' | t }}
                    </button>
                  }
                  @if (can('duplicate')) {
                    <button stMenuItem type="button" (click)="duplicate()">
                      <st-icon name="file" />
                      {{ 'action.duplicate' | t }}
                    </button>
                    <!-- FR-05-002 -->
                    <button stMenuItem type="button" (click)="open('template')" data-save-template>
                      <st-icon name="layout" />
                      {{ 'templates.saveFromEnvelope' | t }}
                    </button>
                  }
                  @if (can('void') || can('delete')) {
                    <hr class="my-1 border-line" />
                  }
                  @if (can('void')) {
                    <button stMenuItem tone="danger" type="button" (click)="open('void')">
                      <st-icon name="x" />
                      {{ 'action.voidEnvelope' | t }}
                    </button>
                  }
                  @if (can('delete')) {
                    <button stMenuItem tone="danger" type="button" (click)="open('delete')">
                      <st-icon name="x" />
                      {{ 'action.deleteDraft' | t }}
                    </button>
                  }
                </st-menu>
              }
            </div>
          </div>
          @if (error()) {
            <p
              class="rounded-md border border-danger bg-danger-subtle px-4 py-3 text-danger"
              role="alert"
            >
              {{ error() }}
            </p>
          }
          @if (env.status === 'voided' && env.voidedAt) {
            <p class="text-body-sm text-ink-muted">
              {{
                'detail.voided' | t: { fecha: format(env.voidedAt), motivo: env.voidReason ?? '' }
              }}
            </p>
          }
          @if (draftWarning()) {
            <p
              class="rounded-md border border-warning bg-warning-subtle px-4 py-3 text-warning"
              role="status"
            >
              {{ draftWarning() }}
            </p>
          }
        </header>

        <section class="flex flex-col gap-3">
          <h2 class="text-heading-md">{{ 'detail.recipients' | t }}</h2>
          <ul class="flex flex-col divide-y divide-line rounded-lg border border-line">
            @for (r of recipients(); track r.id) {
              <li class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div class="flex min-w-0 flex-col">
                  <span class="font-medium">
                    {{ r.name }}
                    <span class="text-body-sm font-normal text-ink-muted"
                      >· {{ typeLabel(r.type) }}</span
                    >
                    @if (env.routingEnabled && r.type === 'signer') {
                      <span class="text-body-sm font-normal text-ink-muted">
                        · {{ 'detail.order' | t: { n: r.routingOrder } }}
                      </span>
                    }
                  </span>
                  <span class="text-body-sm text-ink-muted">
                    {{ r.email }}
                    @if (r.deliveryStatus === 'bounced') {
                      <!-- FR-07-021: the request never arrived; "Corregir" fixes the address. -->
                      <span class="font-medium text-danger"
                        >· {{ 'detail.delivery.bounced' | t }}</span
                      >
                    } @else if (deliveryLabel(r); as delivery) {
                      <span>· {{ delivery }}</span>
                    }
                  </span>
                  <span class="text-body-sm">{{ timeline(r) }}</span>
                  @if (r.declineReason) {
                    <span class="text-body-sm text-danger">
                      {{ 'detail.declineReason' | t: { motivo: r.declineReason } }}
                    </span>
                  }
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  @if (canRemind(r)) {
                    @let next = nextReminderAt(r);
                    <button
                      stButton
                      variant="secondary"
                      size="sm"
                      type="button"
                      [disabled]="!!next"
                      [attr.aria-describedby]="next ? 'next-reminder-' + r.id : null"
                      (click)="remind(r)"
                    >
                      {{ 'action.remind' | t }}
                    </button>
                    @if (next) {
                      <span class="text-caption text-ink-muted" [id]="'next-reminder-' + r.id">{{
                        next
                      }}</span>
                    }
                  }
                  @if (canCorrect(r)) {
                    <button
                      stButton
                      variant="quiet"
                      size="sm"
                      type="button"
                      (click)="startCorrect(r)"
                    >
                      {{ 'action.correctRecipient' | t }}
                    </button>
                  }
                </div>
              </li>
            }
          </ul>
        </section>

        @if (env.status === 'completed' && env.sealing.status !== 'notApplicable') {
          <section class="flex flex-col gap-3" aria-labelledby="sealed-heading">
            <h2 id="sealed-heading" class="text-heading-md">{{ 'detail.sealedFiles' | t }}</h2>
            @switch (env.sealing.status) {
              @case ('sealed') {
                <!-- FR-06-050, AC-06-11: sealed files and the verification code. -->
                <p class="text-body-sm text-seal-text" data-sealed>
                  {{ 'seal.sealed' | t: { fecha: format(env.sealing.sealedAt ?? '') } }}
                  @if (env.sealing.verificationCode) {
                    ·
                    {{ 'seal.verificationCode' | t: { codigo: env.sealing.verificationCode } }}
                  }
                </p>
                <div class="flex flex-wrap gap-2">
                  @for (p of sealedParts; track p.part) {
                    <button
                      stButton
                      variant="secondary"
                      size="sm"
                      type="button"
                      [disabled]="busy()"
                      (click)="downloadSealed(p.part)"
                    >
                      {{ p.label | t }}
                    </button>
                  }
                </div>
              }
              @case ('failed') {
                <p class="text-body-sm text-ink-muted" role="status">{{ 'seal.failed' | t }}</p>
              }
              @default {
                <!-- FR-06-042: "Sellando…" until the seal is in place. -->
                <p class="text-body-sm text-ink-muted" role="status">{{ 'seal.sealing' | t }}</p>
              }
            }
          </section>
        }

        @if (env.auditTrail.length > 0) {
          <section class="flex flex-col gap-3" aria-labelledby="audit-heading">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h2 id="audit-heading" class="text-heading-md">{{ 'detail.audit' | t }}</h2>
              <!-- FR-06-006 -->
              <button
                stButton
                variant="secondary"
                type="button"
                [loading]="busy()"
                (click)="exportAudit()"
                data-export-audit
              >
                <st-icon name="download" />
                {{ 'audit.exportCsv' | t }}
              </button>
            </div>
            @if (env.auditChainValid === true) {
              <p class="text-body-sm text-ink-muted">{{ 'audit.chainOk' | t }}</p>
            } @else if (env.auditChainValid === false) {
              <p class="text-body-sm text-danger" role="alert">{{ 'audit.chainBroken' | t }}</p>
            }
            <!-- FR-06-004: newest first, with actor, Panama and UTC time, IP and device. -->
            <ol class="flex flex-col gap-3 border-l-2 border-line pl-4 text-body-sm">
              @for (e of auditNewestFirst(); track e.id) {
                <li class="flex flex-col gap-0.5" data-audit-event>
                  <span class="flex flex-wrap gap-x-3">
                    <span class="text-ink-muted tabular-nums">{{ format(e.occurredAt) }}</span>
                    <span class="font-medium">{{ auditLabel(e.type) }}</span>
                    @if (auditActor(e); as who) {
                      <span class="text-ink-muted">· {{ who }}</span>
                    }
                  </span>
                  <span class="flex flex-wrap gap-x-3 text-caption text-ink-muted">
                    <span class="tabular-nums">{{
                      'audit.utc' | t: { fecha: formatUtc(e.occurredAt) }
                    }}</span>
                    @if (e.ip) {
                      <span>{{ 'audit.actor.ip' | t: { ip: e.ip } }}</span>
                    }
                    @if (e.userAgent) {
                      <span class="max-w-full truncate" [title]="e.userAgent">{{
                        e.userAgent
                      }}</span>
                    }
                  </span>
                </li>
              }
            </ol>
          </section>
        }

        <st-dialog
          [open]="dialog() === 'void'"
          [heading]="'action.voidEnvelope' | t"
          (closed)="close()"
        >
          <p>{{ 'void.confirm' | t }}</p>
          <form class="flex flex-col gap-4" (submit)="voidEnvelope($event)">
            <label class="flex flex-col gap-1">
              <span class="text-label">{{ 'void.reasonLabel' | t }}</span>
              <textarea
                stInput
                name="reason"
                rows="3"
                required
                [attr.minlength]="limits.voidReasonMinLength"
                [attr.maxlength]="limits.voidReasonMaxLength"
              ></textarea>
            </label>
            <div class="flex justify-end gap-2">
              <button stButton variant="secondary" type="button" (click)="close()">
                {{ 'action.cancel' | t }}
              </button>
              <button stButton variant="danger" type="submit" [loading]="busy()">
                {{ 'action.voidEnvelope' | t }}
              </button>
            </div>
          </form>
        </st-dialog>

        <st-dialog
          [open]="dialog() === 'extend'"
          [heading]="'action.extendExpiry' | t"
          (closed)="close()"
        >
          <form class="flex flex-col gap-4" (submit)="extend($event)">
            <label class="flex flex-col gap-1">
              <span class="text-label">{{ 'detail.newExpiry' | t }}</span>
              <input
                stInput
                type="date"
                name="date"
                required
                [min]="minExpiryDate()"
                [max]="maxExpiryDate()"
              />
            </label>
            <div class="flex justify-end gap-2">
              <button stButton variant="secondary" type="button" (click)="close()">
                {{ 'action.cancel' | t }}
              </button>
              <button stButton type="submit" [loading]="busy()">{{ 'action.save' | t }}</button>
            </div>
          </form>
        </st-dialog>

        <st-dialog
          [open]="dialog() === 'correct'"
          [heading]="'detail.correctTitle' | t"
          (closed)="close()"
        >
          @if (correcting(); as r) {
            <p class="text-body-sm text-ink-muted">{{ 'detail.correctHelp' | t }}</p>
            <form class="flex flex-col gap-4" (submit)="correct($event, r)">
              <label class="flex flex-col gap-1">
                <span class="text-label">{{ 'recipients.name' | t }}</span>
                <input stInput name="name" required [value]="r.name" />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-label">{{ 'recipients.email' | t }}</span>
                <input stInput name="email" type="email" required [value]="r.email" />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-label">{{ 'recipients.phone' | t }}</span>
                <input stInput name="phone" type="tel" [value]="r.phone ?? ''" />
              </label>
              <div class="flex justify-end gap-2">
                <button stButton variant="secondary" type="button" (click)="close()">
                  {{ 'action.cancel' | t }}
                </button>
                <button stButton type="submit" [loading]="busy()">{{ 'action.save' | t }}</button>
              </div>
            </form>
          }
        </st-dialog>

        <st-dialog
          [open]="dialog() === 'template'"
          [heading]="'templates.saveFromEnvelope' | t"
          (closed)="close()"
        >
          @if (dialog() === 'template') {
            <form class="flex flex-col gap-4" (submit)="saveAsTemplate($event)">
              <p class="text-body-sm text-ink-muted">{{ 'templates.saveFromEnvelopeHelp' | t }}</p>
              <label class="flex flex-col gap-1">
                <span class="text-label">{{ 'templates.create.name' | t }}</span>
                <input
                  stInput
                  name="name"
                  required
                  [attr.maxlength]="limits.maxTemplateNameLength"
                  [value]="env.title"
                />
              </label>
              <div class="flex justify-end gap-2">
                <button stButton variant="secondary" type="button" (click)="close()">
                  {{ 'action.cancel' | t }}
                </button>
                <button stButton type="submit" [loading]="busy()">
                  {{ 'templates.saveFromEnvelope' | t }}
                </button>
              </div>
            </form>
          }
        </st-dialog>

        <st-dialog
          [open]="dialog() === 'delete'"
          [heading]="'action.deleteDraft' | t"
          (closed)="close()"
        >
          <p>{{ 'detail.deleteConfirm' | t }}</p>
          <div class="flex justify-end gap-2">
            <button stButton variant="secondary" type="button" (click)="close()">
              {{ 'action.cancel' | t }}
            </button>
            <button
              stButton
              variant="danger"
              type="button"
              [loading]="busy()"
              (click)="deleteDraft()"
            >
              {{ 'action.deleteDraft' | t }}
            </button>
          </div>
        </st-dialog>
      }
    </div>
  `,
})
export class EnvelopeDetailPage {
  readonly id = input.required<string>();

  protected readonly limits = LIMITS;
  protected readonly dialog = signal<DialogKind>(null);
  protected readonly correcting = signal<WorkspaceRecipient | null>(null);

  /** FR-07-022: Enviando, Enviado or Entregado for the recipient's last request. */
  protected deliveryLabel(r: WorkspaceRecipient): string | null {
    return r.deliveryStatus ? translate(`detail.delivery.${r.deliveryStatus}`) : null;
  }
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(
    (inject(Router).currentNavigation()?.extras.state?.['notice'] as string | undefined) ?? null,
  );

  private readonly router = inject(Router);
  private readonly queries = inject(EnvelopeWorkspaceQueries);
  private readonly commands = inject(EnvelopeCommands);
  private readonly templates = inject(TemplateCommands);
  private readonly live = inject(EnvelopeLiveUpdates);
  private readonly signing = inject(MemberSigning);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly toasts = inject(ToastService);

  protected readonly sealedParts = [
    { part: 'documents', label: 'seal.download.documents' },
    { part: 'certificate', label: 'seal.download.certificate' },
    { part: 'all', label: 'seal.download.all' },
  ] as const satisfies readonly { part: SealedPart; label: string }[];

  protected readonly workspace = injectQuery(() => this.queries.workspace(this.id()));
  protected readonly envelope = computed(() => this.workspace.data()?.envelope);
  protected readonly loadError = computed(() => {
    const m = describeError(this.workspace.error());
    return translate(m.key, m.params);
  });

  protected readonly recipients = computed(() =>
    [...(this.envelope()?.recipients ?? [])].sort((a, b) =>
      this.envelope()?.routingEnabled ? a.routingOrder - b.routingOrder : 0,
    ),
  );

  /** BR-03-12: warn during the last 7 days before an untouched draft is deleted. */
  protected readonly draftWarning = computed(() => {
    const at = this.envelope()?.draftDeletesAt;
    if (!at) return null;
    const msLeft = new Date(at).getTime() - Date.now();
    return msLeft <= LIMITS.draftDeletionWarningDays * 86_400_000
      ? translate('detail.draftDeletes', { fecha: formatDateTime(at) })
      : null;
  });

  protected readonly minExpiryDate = computed(() => {
    const at = this.envelope()?.expiresAt;
    return at ? panamaDate(new Date(new Date(at).getTime() + 86_400_000)) : '';
  });
  protected readonly maxExpiryDate = computed(() =>
    panamaDate(new Date(Date.now() + LIMITS.maxExpiryDays * 86_400_000)),
  );

  protected morphName(id: string): string {
    return envelopeMorphName(id);
  }

  constructor() {
    // The command palette offers the last envelopes opened.
    trackRecentEnvelope(this.envelope);
    // Confirmations ("Enviamos el sobre…", "Extendimos…") show as a toast (navigation audit, motion).
    effect(() => {
      const text = this.notice();
      if (!text) return;
      untracked(() => {
        this.toasts.show(text);
        this.notice.set(null);
      });
    });
    // FR-03-051: live status while the page is open.
    effect(() => {
      const id = this.id();
      untracked(() => this.live.watch(id, this.destroyRef));
    });
  }

  protected can(action: string): boolean {
    return (this.envelope()?.allowedActions ?? []).includes(action as never);
  }

  /** BR-03-09: only signers whose turn has started and who have not finished. */
  protected canRemind(r: WorkspaceRecipient): boolean {
    return (
      this.can('remind') && r.type === 'signer' && (r.status === 'sent' || r.status === 'viewed')
    );
  }

  /** FR-03-052: one manual reminder per recipient per hour; null when allowed now. */
  protected nextReminderAt(r: WorkspaceRecipient): string | null {
    if (!r.lastReminderAt) return null;
    const at = new Date(r.lastReminderAt).getTime() + LIMITS.manualReminderCooldownMs;
    if (at <= Date.now()) return null;
    return translate('detail.remindAvailableAt', { hora: formatDateTime(new Date(at)).slice(-5) });
  }

  /** BR-03-08, AC-03-09: not once signed or declined. */
  protected canCorrect(r: WorkspaceRecipient): boolean {
    return this.can('correctRecipient') && r.status !== 'signed' && r.status !== 'declined';
  }

  protected typeLabel(type: string): string {
    return translate(`recipient.type.${type}` as MessageKey);
  }

  protected timeline(r: WorkspaceRecipient): string {
    if (r.type === 'cc') return translate('detail.timeline.ccOnly');
    const parts: string[] = [];
    if (r.sentAt) parts.push(translate('detail.timeline.sent', { fecha: this.format(r.sentAt) }));
    if (r.viewedAt)
      parts.push(translate('detail.timeline.viewed', { fecha: this.format(r.viewedAt) }));
    if (r.signedAt)
      parts.push(translate('detail.timeline.signed', { fecha: this.format(r.signedAt) }));
    if (r.declinedAt)
      parts.push(translate('detail.timeline.declined', { fecha: this.format(r.declinedAt) }));
    if (parts.length === 0) {
      return this.envelope()?.status === 'draft' ? '' : translate('detail.timeline.waiting');
    }
    return parts.join(' · ');
  }

  protected auditLabel(type: string): string {
    const key = `audit.${type}`;
    return isMessageKey(key) ? translate(key) : type;
  }

  protected readonly auditNewestFirst = computed(() =>
    [...(this.envelope()?.auditTrail ?? [])].reverse(),
  );

  /** The person who acted, or the recipient the event is about; SignaTrak for system events. */
  protected auditActor(e: {
    actorKind: string;
    actorName?: string | null;
    recipientId?: string | null;
  }): string | null {
    if (e.actorName) return e.actorName;
    if (e.recipientId) return this.nameOf(e.recipientId);
    return e.actorKind === 'system' ? translate('audit.actor.system') : null;
  }

  protected formatUtc(value: string): string {
    return formatDateTimeUtc(value);
  }

  protected nameOf(recipientId: string): string | null {
    return this.envelope()?.recipients.find((r) => r.id === recipientId)?.name ?? null;
  }

  protected format(value: string): string {
    return formatDateTime(value);
  }

  protected open(kind: Exclude<DialogKind, null>): void {
    this.error.set(null);
    this.dialog.set(kind);
  }

  protected close(): void {
    this.dialog.set(null);
    this.correcting.set(null);
  }

  protected startCorrect(r: WorkspaceRecipient): void {
    this.correcting.set(r);
    this.open('correct');
  }

  protected remind(r: WorkspaceRecipient): Promise<void> {
    return this.run(
      () => this.commands.remind(this.id(), r.id),
      translate('detail.reminded', { nombre: r.name }),
    );
  }

  protected correct(event: Event, r: WorkspaceRecipient): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const email = String(data.get('email'));
    return this.run(
      () =>
        this.commands.correctRecipient(this.id(), r.id, {
          name: String(data.get('name')),
          email,
          phone: String(data.get('phone') ?? '') || null,
        }),
      translate('detail.corrected', { email: email.trim().toLowerCase() }),
    );
  }

  protected extend(event: Event): Promise<void> {
    event.preventDefault();
    const date = String(new FormData(event.target as HTMLFormElement).get('date'));
    return this.run(
      () => this.commands.extendExpiry(this.id(), date),
      translate('detail.extended'),
    );
  }

  protected voidEnvelope(event: Event): Promise<void> {
    event.preventDefault();
    const reason = String(new FormData(event.target as HTMLFormElement).get('reason'));
    return this.run(() => this.commands.void(this.id(), reason), translate('detail.voidedNotice'));
  }

  protected async sign(): Promise<void> {
    await this.run(async () => {
      const { token } = await this.signing.start(this.id());
      await this.router.navigate(['/firmar', token]);
    });
  }

  /** FR-06-050: short-lived signed URL, opened in place so the browser downloads it. */
  protected async downloadSealed(part: SealedPart): Promise<void> {
    await this.run(async () => {
      const url = await this.commands.sealedDownloadUrl(this.id(), part);
      this.openUrl(url);
    });
  }

  /** FR-06-006 */
  protected async exportAudit(): Promise<void> {
    await this.run(async () => {
      const { fileName, file } = await this.commands.auditCsv(this.id());
      this.saveFile(fileName, file);
    });
  }

  /** Separate so tests can observe the download without leaving jsdom. */
  protected saveFile(fileName: string, file: Blob): void {
    const url = URL.createObjectURL(file);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  }

  /** Separate so tests can observe navigation without leaving jsdom. */
  protected openUrl(url: string): void {
    this.document.defaultView?.location.assign(url);
  }

  protected async duplicate(): Promise<void> {
    await this.run(async () => {
      const copyId = await this.commands.duplicate(this.id());
      await this.router.navigate(['/sobres', copyId, 'editar']);
    });
  }

  /** FR-05-002: a private template, opened in the template editor. */
  protected async saveAsTemplate(event: Event): Promise<void> {
    event.preventDefault();
    const name = String(new FormData(event.target as HTMLFormElement).get('name') ?? '');
    await this.run(async () => {
      const templateId = await this.templates.saveFromEnvelope(this.id(), name);
      await this.router.navigate(['/plantillas', templateId, 'editar']);
    });
  }

  protected async deleteDraft(): Promise<void> {
    await this.run(async () => {
      await this.commands.deleteDraft(this.id());
      // A toast, not the notice: this page is gone once Inicio opens.
      this.toasts.show(translate('detail.deleted'));
      await this.router.navigate(['/']);
    });
  }

  private async run(action: () => Promise<unknown>, success?: string): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      this.error.set(null);
      this.notice.set(success ?? null);
      this.close();
    } catch (error) {
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
      this.notice.set(null);
      this.close();
    } finally {
      this.busy.set(false);
    }
  }
}
