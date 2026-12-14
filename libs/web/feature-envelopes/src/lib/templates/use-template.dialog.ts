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
import { ButtonDirective, DialogComponent, InputDirective, TranslatePipe } from '@signatrak/web/ui';
import { translate } from '@signatrak/shared/i18n';
import type { DroppedRolesState, TemplateRole } from './template-model';

interface Fill {
  key: string;
  name: string;
  email: string;
  phone: string;
}

/** "Usar plantilla" (FR-05-030, FR-05-031): one row per role, then a draft on Revisar y enviar. */
@Component({
  selector: 'st-use-template-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonDirective, DialogComponent, InputDirective, TranslatePipe],
  template: `
    <st-dialog [open]="true" [heading]="heading()" (closed)="closed.emit()">
      @if (detail.isPending()) {
        <p class="text-ink-muted" role="status">{{ 'templates.editor.loading' | t }}</p>
      } @else if (detail.isError()) {
        <p class="text-danger" role="alert">{{ loadError() }}</p>
      } @else {
        <form class="flex flex-col gap-4" (submit)="submit($event)">
          <p class="text-body-sm text-ink-muted">{{ 'templates.use.help' | t }}</p>
          @for (role of roles(); track role.id; let i = $index) {
            <fieldset class="flex flex-col gap-2 rounded-md border border-line p-3" data-role-row>
              <legend class="px-1 text-label">
                {{ role.name }}
                <span class="text-ink-muted"
                  >·
                  {{
                    (role.type === 'signer' ? 'recipient.type.signer' : 'recipient.type.cc') | t
                  }}</span
                >
              </legend>
              <div class="grid gap-2 sm:grid-cols-2">
                <label class="flex flex-col gap-1">
                  <span class="text-label">{{ 'recipients.name' | t }}</span>
                  <input
                    stInput
                    autocomplete="off"
                    [value]="fills()[i].name"
                    (input)="set(i, 'name', $event)"
                  />
                </label>
                <label class="flex flex-col gap-1">
                  <span class="text-label">{{ 'recipients.email' | t }}</span>
                  <input
                    stInput
                    type="email"
                    autocomplete="off"
                    [value]="fills()[i].email"
                    (input)="set(i, 'email', $event)"
                  />
                </label>
                <!-- FR-05-030: phone only for roles that verify by SMS. -->
                @if (
                  role.type === 'signer' && role.verificationMethod === 'sms' && smsAvailable()
                ) {
                  <label class="flex flex-col gap-1">
                    <span class="text-label">{{ 'recipients.phone' | t }}</span>
                    <input
                      stInput
                      type="tel"
                      [value]="fills()[i].phone"
                      (input)="set(i, 'phone', $event)"
                    />
                  </label>
                }
              </div>
              @if (role.fixedEmail) {
                <p class="text-caption text-ink-muted">{{ 'templates.use.fixed' | t }}</p>
              }
            </fieldset>
          }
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
  protected readonly smsAvailable = computed(() => !!this.session.member()?.smsAvailable);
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
      });
      const state: DroppedRolesState = { droppedRoles: result.droppedRoles };
      // FR-05-031: the sender lands on "Revisar y enviar".
      await this.router.navigate(['/sobres', result.envelopeId, 'editar'], {
        queryParams: { paso: 'revisar' },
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
