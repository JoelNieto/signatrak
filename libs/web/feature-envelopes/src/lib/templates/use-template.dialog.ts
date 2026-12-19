import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query';
import {
  describeError,
  errorReason,
  SessionState,
  TemplateCommands,
  TemplateQueries,
} from '@signatrak/web/data-access';
import { ButtonDirective, DialogComponent, TranslatePipe } from '@signatrak/web/ui';
import { translate } from '@signatrak/shared/i18n';
import type { DroppedRolesState, TemplateRole } from './template-model';
import { TABLE_ADD_CELL } from '../editor/table-cells';

interface Fill {
  key: string;
  name: string;
  email: string;
  phone: string;
}

/**
 * "Usar plantilla" (FR-05-030, FR-05-031): a table with one row per role, then a draft.
 * Sender values are filled in the draft's "Datos del sobre" step (FR-05-053, FR-05-060).
 */
@Component({
  selector: 'st-use-template-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, TranslatePipe],
  template: `
    <st-dialog size="wide" [open]="true" [heading]="heading()" (closed)="closed.emit()">
      @if (detail.isPending()) {
        <p class="text-ink-muted" role="status">{{ 'templates.editor.loading' | t }}</p>
      } @else if (detail.isError()) {
        <p class="text-danger" role="alert">{{ loadError() }}</p>
      } @else {
        <form class="flex flex-col gap-4" (submit)="submit($event)">
          <p class="text-body-sm text-ink-muted">{{ 'templates.use.help' | t }}</p>
          <!-- FR-05-030: one row per role, as in Destinatarios; each cell is its own control. -->
          <div class="overflow-x-auto rounded-lg border border-line">
            <table class="w-full min-w-[40rem] border-collapse text-body-sm" data-roles-table>
              <thead class="bg-surface-raised text-left text-label text-ink-muted">
                <tr>
                  <th scope="col" class="w-44 px-3 py-2 font-medium">
                    {{ 'templates.roles.name' | t }}
                  </th>
                  <th scope="col" class="px-1 py-2 font-medium">{{ 'recipients.name' | t }}</th>
                  <th scope="col" class="px-1 py-2 font-medium">{{ 'recipients.email' | t }}</th>
                  @if (anySms()) {
                    <th scope="col" class="w-40 px-1 py-2 font-medium">
                      {{ 'recipients.phone' | t }}
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (role of roles(); track role.id; let i = $index) {
                  <tr class="border-t border-line align-middle" data-role-row>
                    <th scope="row" class="px-3 py-2 text-left font-normal">
                      <span class="block font-medium text-ink">{{ role.name }}</span>
                      <span class="block text-caption text-ink-muted">{{
                        (role.type === 'signer' ? 'recipient.type.signer' : 'recipient.type.cc') | t
                      }}</span>
                      @if (role.fixedEmail) {
                        <span class="block text-caption text-ink-muted">{{
                          'templates.use.fixed' | t
                        }}</span>
                      }
                    </th>
                    <td class="px-1 py-1">
                      <input
                        [class]="cell"
                        autocomplete="off"
                        [value]="fills()[i].name"
                        [attr.aria-label]="('recipients.name' | t) + ': ' + role.name"
                        (input)="set(i, 'name', $event)"
                      />
                    </td>
                    <td class="px-1 py-1">
                      <input
                        [class]="cell"
                        type="email"
                        autocomplete="off"
                        [value]="fills()[i].email"
                        [attr.aria-label]="('recipients.email' | t) + ': ' + role.name"
                        (input)="set(i, 'email', $event)"
                      />
                    </td>
                    @if (anySms()) {
                      <td class="px-1 py-1">
                        <!-- FR-05-030: phone only for roles that verify by SMS. -->
                        @if (needsPhone(role)) {
                          <input
                            [class]="cell"
                            type="tel"
                            [value]="fills()[i].phone"
                            [attr.aria-label]="('recipients.phone' | t) + ': ' + role.name"
                            (input)="set(i, 'phone', $event)"
                          />
                        }
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (needsConfirm()) {
            <label class="flex items-center gap-2 text-label">
              <input
                type="checkbox"
                class="size-5 accent-brand focus-ring"
                [checked]="confirmSame()"
                (change)="confirmSame.set($any($event.target).checked)"
              />
              {{ 'templates.use.confirmSame' | t }}
            </label>
          }
          @if (error()) {
            <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
          }
          <div class="flex justify-end gap-2">
            <button stButton variant="secondary" type="button" (click)="closed.emit()">
              {{ 'action.cancel' | t }}
            </button>
            <button stButton type="submit" [loading]="saving()">
              {{ 'templates.use.submit' | t }}
            </button>
          </div>
        </form>
      }
    </st-dialog>
  `,
})
export class UseTemplateDialog {
  readonly templateId = input.required<string>();
  readonly closed = output<void>();

  protected readonly fills = signal<Fill[]>([]);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly needsConfirm = signal(false);
  protected readonly confirmSame = signal(false);

  private readonly queries = inject(TemplateQueries);
  private readonly commands = inject(TemplateCommands);
  private readonly session = inject(SessionState);
  private readonly router = inject(Router);

  protected readonly detail = injectQuery(() => this.queries.detail(this.templateId()));
  protected readonly roles = computed<readonly TemplateRole[]>(() =>
    [...(this.detail.data()?.template.roles ?? [])].sort((a, b) => a.routingOrder - b.routingOrder),
  );
  /** FR-05-031: a template with sender fields opens its draft on "Datos del sobre". */
  private readonly hasSenderFields = computed(
    () => (this.detail.data()?.template.senderFields.length ?? 0) > 0,
  );
  protected readonly smsAvailable = computed(() => !!this.session.member()?.smsAvailable);
  protected readonly anySms = computed(() => this.roles().some((r) => this.needsPhone(r)));
  /** Bordered, like Destinatarios' add row: every cell here is to be filled in. */
  protected readonly cell = TABLE_ADD_CELL;
  protected readonly heading = computed(() =>
    translate('templates.use.title', { nombre: this.detail.data()?.template.name ?? '' }),
  );
  protected readonly loadError = computed(() => {
    const m = describeError(this.detail.error());
    return translate(m.key, m.params);
  });

  constructor() {
    // AC-05-07: fixed people arrive filled in, and stay editable.
    effect(() => {
      this.fills.set(
        this.roles().map((r) => ({
          key: r.key,
          name: r.fixedName ?? '',
          email: r.fixedEmail ?? '',
          phone: r.fixedPhone ?? '',
        })),
      );
    });
  }

  protected needsPhone(role: TemplateRole): boolean {
    return role.type === 'signer' && role.verificationMethod === 'sms' && this.smsAvailable();
  }

  protected set(index: number, prop: 'name' | 'email' | 'phone', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.fills.update((list) => list.map((f, i) => (i === index ? { ...f, [prop]: value } : f)));
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    this.saving.set(true);
    this.error.set(null);
    try {
      const result = await this.commands.use(this.templateId(), {
        fills: this.fills().map((f) => ({
          key: f.key,
          name: f.name,
          email: f.email,
          phone: f.phone || null,
        })),
        confirmSignerAndCopy: this.confirmSame(),
        // Sender values keep their defaults until "Datos del sobre" (FR-05-053).
        fields: [],
      });
      const state: DroppedRolesState = { droppedRoles: result.droppedRoles };
      // FR-05-031: "Datos del sobre" when there are values to fill, else "Revisar y enviar".
      await this.router.navigate(['/sobres', result.envelopeId, 'editar'], {
        queryParams: { paso: this.hasSenderFields() ? 'datos' : 'revisar' },
        state,
      });
      this.closed.emit();
    } catch (error) {
      if (errorReason(error) === 'confirmSignerAndCopy') this.needsConfirm.set(true);
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
    } finally {
      this.saving.set(false);
    }
  }
}
