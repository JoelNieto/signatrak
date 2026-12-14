import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import {
  describeError,
  MemberSession,
  OrganizationAdmin,
  type ErrorMessage,
  type InvitationsQuery,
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
import {
  canChangeRole,
  canLeave,
  canManageMembers,
  canRemoveMember,
  canTransferOwnership,
  LIMITS,
} from '@signatrak/shared/domain';
import { formatDateTime, translate, type MessageKey } from '@signatrak/shared/i18n';
import { splitEmails } from './emails';

type Member = MembersQuery['members'][number];
type Invitation = InvitationsQuery['invitations'][number];
type Tab = 'members' | 'invitations';
type Dialog =
  | { kind: 'invite' }
  | { kind: 'remove'; member: Member }
  | { kind: 'transfer'; member: Member }
  | { kind: 'leave' }
  | null;

/**
 * "Miembros" at /organizacion/miembros (FR-02-010..015, FR-02-001, FR-02-004).
 * Everyone sees the list; only the Owner and Admins see the actions, and the
 * server checks every one of them again (BR-02-07).
 */
@Component({
  selector: 'st-members-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonDirective,
    DialogComponent,
    IconComponent,
    InputDirective,
    MenuComponent,
    MenuItemDirective,
    MenuTriggerDirective,
    TranslatePipe,
  ],
  template: `
    <div class="page flex flex-col gap-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-heading-lg">{{ 'org.members.title' | t }}</h1>
        <div class="flex gap-2">
          @if (self() && canLeaveSelf()) {
            <button stButton variant="quiet" type="button" (click)="open({ kind: 'leave' })">
              {{ 'org.members.leave' | t }}
            </button>
          }
          @if (manager()) {
            <button stButton type="button" (click)="open({ kind: 'invite' })" data-invite>
              {{ 'org.members.invite' | t }}
            </button>
          }
        </div>
      </div>

      @if (manager()) {
        <div class="flex gap-2 border-b border-line" role="tablist">
          @for (t of tabs; track t.id) {
            <button
              type="button"
              role="tab"
              class="-mb-px border-b-2 px-3 py-2 text-label focus-ring"
              [class.border-brand]="tab() === t.id"
              [class.border-transparent]="tab() !== t.id"
              [attr.aria-selected]="tab() === t.id"
              (click)="selectTab(t.id)"
            >
              {{ t.label | t }}
              @if (t.id === 'invitations' && invitations().length > 0) {
                ({{ invitations().length }})
              }
            </button>
          }
        </div>
      }

      @if (notice(); as n) {
        <p class="rounded-md bg-brand-subtle p-3 text-body-sm" role="status" data-notice>
          {{ n }}
        </p>
      }
      @if (problem(); as p) {
        <p class="text-body-sm text-danger" role="alert">{{ p.key | t: p.params }}</p>
      }

      @if (tab() === 'members') {
        <!-- Audit A3: a visible label, not a placeholder. -->
        <label class="flex flex-col gap-1 sm:max-w-sm" for="st-mb-search">
          <span class="text-label">{{ 'org.members.search' | t }}</span>
          <input
            stInput
            id="st-mb-search"
            type="search"
            class="w-full"
            [attr.maxlength]="searchMax"
            (input)="search($event)"
          />
        </label>
        <ul class="divide-y divide-line rounded-lg border border-line bg-surface" data-members>
          @for (m of members(); track m.userId) {
            <!-- Audit L4: one compact row per member; Transferir and Quitar sit in the row's menu. -->
            <li
              class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_10rem_2.5rem]"
            >
              <div class="min-w-0">
                <p class="truncate text-label">
                  {{ m.name }}
                  @if (m.userId === self()?.id) {
                    <span class="text-caption text-ink-muted">{{ 'org.members.you' | t }}</span>
                  }
                </p>
                <p class="truncate text-body-sm text-ink-muted">{{ m.email }}</p>
              </div>
              <p
                class="col-span-2 row-start-2 text-caption text-ink-muted md:col-span-1 md:row-start-auto"
              >
                {{ (m.twoFactorEnabled ? 'org.members.mfaOn' : 'org.members.mfaOff') | t }}
                ·
                @if (m.lastSignInAt) {
                  {{ 'org.members.lastSignIn' | t: { fecha: when(m.lastSignInAt) } }}
                } @else {
                  {{ 'org.members.neverSignedIn' | t }}
                }
              </p>
              <div class="flex items-center justify-end gap-1 md:contents">
                <div class="md:justify-self-start">
                  @if (roleEditable(m)) {
                    <label class="sr-only" [for]="'st-role-' + m.userId">{{
                      'org.members.changeRole' | t
                    }}</label>
                    <select
                      stInput
                      class="h-9 w-36 text-body-sm"
                      [id]="'st-role-' + m.userId"
                      [disabled]="busy()"
                      (change)="changeRole(m, $event)"
                    >
                      @for (r of assignable; track r) {
                        <option [value]="r" [selected]="r === m.role">{{ roleLabel(r) }}</option>
                      }
                    </select>
                  } @else {
                    <span class="text-body-sm" data-role>{{ roleLabel(m.role) }}</span>
                  }
                </div>
                <div class="justify-self-end">
                  @if (transferable(m) || removable(m)) {
                    <st-menu
                      [label]="'org.members.actions' | t: { nombre: m.name }"
                      placement="below-end"
                      panelClass="w-56"
                    >
                      <button
                        stMenuTrigger
                        type="button"
                        class="grid size-9 place-items-center rounded-md text-ink-muted focus-ring hover:bg-surface-sunken hover:text-ink"
                        [attr.aria-label]="'org.members.actions' | t: { nombre: m.name }"
                        data-member-actions
                      >
                        <st-icon name="more" />
                      </button>
                      @if (transferable(m)) {
                        <button
                          stMenuItem
                          type="button"
                          (click)="open({ kind: 'transfer', member: m })"
                        >
                          {{ 'org.members.transfer' | t }}
                        </button>
                      }
                      @if (removable(m)) {
                        <button
                          stMenuItem
                          tone="danger"
                          type="button"
                          (click)="open({ kind: 'remove', member: m })"
                        >
                          {{ 'org.members.remove' | t }}
                        </button>
                      }
                    </st-menu>
                  }
                </div>
              </div>
            </li>
          } @empty {
            <li class="p-4 text-body-sm text-ink-muted">{{ 'org.members.none' | t }}</li>
          }
        </ul>
      } @else {
        <ul class="divide-y divide-line rounded-lg border border-line bg-surface" data-invitations>
          @for (i of invitations(); track i.id) {
            <li class="flex flex-wrap items-center justify-between gap-3 p-4">
              <div class="min-w-0">
                <p class="truncate text-label">{{ i.email }}</p>
                <p class="text-caption text-ink-muted">
                  {{ roleLabel(i.role) }} ·
                  {{ 'org.invitations.by' | t: { nombre: i.invitedByName ?? '—' } }} ·
                  @if (i.expired) {
                    <span class="text-danger">{{ 'org.invitations.expired' | t }}</span>
                  } @else {
                    {{ 'org.invitations.expires' | t: { fecha: when(i.expiresAt) } }}
                  }
                </p>
              </div>
              <div class="flex gap-2">
                <button
                  stButton
                  variant="secondary"
                  size="sm"
                  type="button"
                  [disabled]="busy()"
                  (click)="resend(i)"
                >
                  {{ 'org.invitations.resend' | t }}
                </button>
                <button
                  stButton
                  variant="quiet"
                  size="sm"
                  type="button"
                  [disabled]="busy()"
                  (click)="revoke(i)"
                >
                  {{ 'org.invitations.revoke' | t }}
                </button>
              </div>
            </li>
          } @empty {
            <li class="p-4 text-body-sm text-ink-muted">{{ 'org.invitations.none' | t }}</li>
          }
        </ul>
      }
    </div>

    <st-dialog
      [open]="dialog()?.kind === 'invite'"
      [heading]="'org.invite.title' | t"
      (closed)="close()"
    >
      <form class="flex flex-col gap-3" (submit)="invite($event)" novalidate>
        <label for="st-inv-emails" class="text-label">{{ 'org.invite.emails' | t }}</label>
        <textarea
          stInput
          id="st-inv-emails"
          name="emails"
          rows="4"
          aria-describedby="st-inv-emails-hint"
        ></textarea>
        <p id="st-inv-emails-hint" class="text-caption text-ink-muted">
          {{ 'org.invite.emailsHint' | t: { max: inviteMax } }}
        </p>
        <label for="st-inv-role" class="text-label">{{ 'org.invite.role' | t }}</label>
        <select stInput id="st-inv-role" name="role">
          @for (r of assignable; track r) {
            <option [value]="r">{{ roleLabel(r) }}</option>
          }
        </select>
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (dialogProblem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <div class="flex justify-end gap-2">
          <button stButton variant="quiet" type="button" (click)="close()">
            {{ 'org.cancel' | t }}
          </button>
          <button stButton type="submit" [loading]="busy()">{{ 'org.invite.send' | t }}</button>
        </div>
      </form>
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'remove' || dialog()?.kind === 'leave'"
      [heading]="(dialog()?.kind === 'leave' ? 'org.leave.title' : 'org.remove.title') | t"
      (closed)="close()"
    >
      <form class="flex flex-col gap-3" (submit)="confirmHandOver($event)" novalidate>
        <p class="text-body">
          @if (target(); as m) {
            {{ 'org.remove.confirm' | t: { nombre: m.name } }}
          } @else {
            {{ 'org.leave.confirm' | t }}
          }
        </p>
        <label for="st-handover" class="text-label">{{ 'org.handOver.label' | t }}</label>
        <select stInput id="st-handover" name="handOverTo">
          @for (m of handOverChoices(); track m.userId) {
            <option [value]="m.userId">{{ m.name }} ({{ m.email }})</option>
          }
        </select>
        <p class="min-h-5 text-body-sm text-danger" role="alert">
          @if (dialogProblem(); as p) {
            {{ p.key | t: p.params }}
          }
        </p>
        <div class="flex justify-end gap-2">
          <button stButton variant="quiet" type="button" (click)="close()">
            {{ 'org.cancel' | t }}
          </button>
          <button stButton variant="danger" type="submit" [loading]="busy()">
            {{ (dialog()?.kind === 'leave' ? 'org.members.leave' : 'org.remove.submit') | t }}
          </button>
        </div>
      </form>
    </st-dialog>

    <st-dialog
      [open]="dialog()?.kind === 'transfer'"
      [heading]="'org.transfer.title' | t"
      (closed)="close()"
    >
      <p class="text-body">
        {{ 'org.transfer.confirm' | t: { nombre: target()?.name ?? '' } }}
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
        <button stButton type="button" [loading]="busy()" (click)="transfer()">
          {{ 'org.transfer.submit' | t }}
        </button>
      </div>
    </st-dialog>
  `,
})
export class MembersPage implements OnInit {
  private readonly admin = inject(OrganizationAdmin);
  private readonly session = inject(MemberSession);

  protected readonly tabs: { id: Tab; label: MessageKey }[] = [
    { id: 'members', label: 'org.members.tab' },
    { id: 'invitations', label: 'org.invitations.tab' },
  ];
  protected readonly assignable: MemberRole[] = ['member', 'admin'];
  protected readonly inviteMax = LIMITS.maxInvitesPerRequest;
  protected readonly searchMax = LIMITS.maxMemberSearchLength;

  protected readonly tab = signal<Tab>('members');
  protected readonly members = signal<Member[]>([]);
  protected readonly invitations = signal<Invitation[]>([]);
  protected readonly dialog = signal<Dialog>(null);
  protected readonly busy = signal(false);
  protected readonly notice = signal<string | null>(null);
  protected readonly problem = signal<ErrorMessage | null>(null);
  protected readonly dialogProblem = signal<ErrorMessage | null>(null);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private query = '';

  protected readonly self = computed(() => {
    const m = this.session.member();
    if (!m) return null;
    const role = m.organizations.find((o) => o.id === m.activeOrganizationId)?.role;
    return role ? { id: m.id, role: role as MemberRole } : null;
  });
  protected readonly manager = computed(() => {
    const s = this.self();
    return !!s && canManageMembers(s.role);
  });
  protected readonly canLeaveSelf = computed(() => {
    const s = this.self();
    return !!s && canLeave(s.role);
  });
  protected readonly target = computed(() => {
    const d = this.dialog();
    return d && (d.kind === 'remove' || d.kind === 'transfer') ? d.member : null;
  });
  /** BR-02-06: someone else in the organization takes the envelopes. */
  protected readonly handOverChoices = computed(() => {
    const leaving = this.target()?.userId ?? this.self()?.id;
    return this.members().filter((m) => m.userId !== leaving);
  });

  /** `?invitar=1` (the command palette's "Invitar miembros") opens the invite dialog. */
  readonly invitar = input<string | undefined>();

  async ngOnInit(): Promise<void> {
    if (this.invitar() && this.manager()) this.open({ kind: 'invite' });
    await this.load();
  }

  protected roleLabel(role: MemberRole): string {
    return translate(`org.role.${role}` as MessageKey);
  }

  protected when(value: unknown): string {
    return formatDateTime(new Date(value as string));
  }

  protected roleEditable(m: Member): boolean {
    const s = this.self();
    return (
      !!s &&
      canChangeRole({ userId: s.id, role: s.role }, m, m.role === 'admin' ? 'member' : 'admin')
    );
  }

  protected removable(m: Member): boolean {
    const s = this.self();
    return !!s && canRemoveMember({ userId: s.id, role: s.role }, m);
  }

  protected transferable(m: Member): boolean {
    const s = this.self();
    return !!s && canTransferOwnership({ userId: s.id, role: s.role }, m);
  }

  protected selectTab(tab: Tab): void {
    this.tab.set(tab);
    this.notice.set(null);
  }

  protected open(dialog: NonNullable<Dialog>): void {
    this.dialogProblem.set(null);
    this.dialog.set(dialog);
  }

  protected close(): void {
    this.dialog.set(null);
  }

  protected search(event: Event): void {
    this.query = (event.target as HTMLInputElement).value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.loadMembers(), 250);
  }

  /** FR-02-001, FR-02-005 */
  protected async invite(event: Event): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const emails = splitEmails(String(data.get('emails') ?? ''));
    const role = String(data.get('role') ?? 'member') as MemberRole;
    if (emails.length === 0) {
      this.dialogProblem.set({ key: 'error.inviteEmailsRequired', params: {} });
      return;
    }
    await this.run(async () => {
      const result = await this.admin.invite(emails, role);
      const lines = [
        ...(result.invited.length > 0
          ? [translate('org.invite.sent', { n: result.invited.length })]
          : []),
        ...result.alreadyMember.map((email) => translate('org.invite.alreadyMember', { email })),
        ...result.alreadyInvited.map((email) => translate('org.invite.alreadyInvited', { email })),
      ];
      this.notice.set(lines.join(' '));
      (event.target as HTMLFormElement).reset();
      this.close();
      await this.loadInvitations();
    }, true);
  }

  protected async resend(i: Invitation): Promise<void> {
    await this.run(async () => {
      await this.admin.resendInvitation(i.id);
      this.notice.set(translate('org.invitations.resent', { email: i.email }));
      await this.loadInvitations();
    });
  }

  protected async revoke(i: Invitation): Promise<void> {
    await this.run(async () => {
      await this.admin.revokeInvitation(i.id);
      await this.loadInvitations();
    });
  }

  /** FR-02-011 */
  protected async changeRole(m: Member, event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    const role = select.value as MemberRole;
    await this.run(async () => {
      await this.admin.changeRole(m.userId, role);
      await this.loadMembers();
    });
    if (this.problem()) select.value = m.role;
  }

  /** FR-02-012 (remove) and FR-02-013 (leave), both with a hand-over. */
  protected async confirmHandOver(event: Event): Promise<void> {
    event.preventDefault();
    const handOverTo = String(
      new FormData(event.target as HTMLFormElement).get('handOverTo') ?? '',
    );
    const target = this.target();
    await this.run(async () => {
      if (target) {
        await this.admin.remove(target.userId, handOverTo);
        this.close();
        await this.loadMembers();
      } else {
        await this.admin.leave(handOverTo || null);
        // FR-02-015: the session moves to another organization, or to the empty state.
        location.assign('/');
      }
    }, true);
  }

  /** FR-02-014: the server asks for a fresh sign-in when the session is older. */
  protected async transfer(): Promise<void> {
    const target = this.target();
    if (!target) return;
    await this.run(async () => {
      await this.admin.transferOwnership(target.userId);
      location.assign('/organizacion/miembros');
    }, true);
  }

  private async load(): Promise<void> {
    await this.loadMembers();
    if (this.manager()) await this.loadInvitations();
  }

  private async loadMembers(): Promise<void> {
    try {
      this.members.set(await this.admin.members(this.query.trim()));
    } catch (error) {
      this.problem.set(describeError(error));
    }
  }

  private async loadInvitations(): Promise<void> {
    try {
      this.invitations.set(await this.admin.invitations());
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
