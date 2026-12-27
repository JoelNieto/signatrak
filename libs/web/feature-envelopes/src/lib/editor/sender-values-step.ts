import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  signal,
} from '@angular/core';
import { describeError, EnvelopeCommands } from '@signatrak/web/data-access';
import { TranslatePipe } from '@signatrak/web/ui';
import { translate } from '@signatrak/shared/i18n';
import { pageList, SenderValueField, senderKeysInOrder, senderValueInputId } from './sender-value';
import type { Workspace } from './workspace';

/**
 * Paso "Datos del sobre" (FR-05-060): the sender's values, one row per key in
 * document order, in a table like Destinatarios. Each value saves on change and
 * fills every placement of its key (FR-05-052).
 */
@Component({
  selector: 'st-sender-values-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SenderValueField, TranslatePipe],
  template: `
    <section class="flex flex-col gap-4">
      <p class="text-body-sm text-ink-muted">{{ 'templates.senderFields.hint' | t }}</p>
      <div class="overflow-x-auto rounded-lg border border-line">
        <table class="w-full min-w-[40rem] border-collapse text-body-sm" data-sender-values-table>
          <thead class="bg-surface-raised text-left text-label text-ink-muted">
            <tr>
              <th scope="col" class="w-1/3 px-3 py-2 font-medium">
                {{ 'templates.senderFields.column' | t }}
              </th>
              <th scope="col" class="px-1 py-2 font-medium">{{ 'fields.sender.value' | t }}</th>
              <th scope="col" class="w-32 px-3 py-2 font-medium">{{ 'fields.pages' | t }}</th>
            </tr>
          </thead>
          <tbody>
            @for (k of keys(); track k.key) {
              <tr class="border-t border-line align-top" [attr.data-sender-value]="k.key">
                <th scope="row" class="px-3 py-3 text-left font-medium text-ink">
                  {{ k.label }}
                  @if (k.required) {
                    <span class="text-ink-muted" aria-hidden="true">*</span>
                  }
                </th>
                <td class="px-1 py-1">
                  <st-sender-value
                    variant="cell"
                    [rules]="k"
                    [value]="k.value"
                    [inputId]="inputId(k.key)"
                    (committed)="setValue(k.key, $event)"
                  />
                  @if (problems().get(k.key); as problem) {
                    <p class="px-2 py-1 text-body-sm text-danger" role="alert" data-value-problem>
                      {{ problem }}
                    </p>
                  }
                </td>
                <td class="px-3 py-3 text-ink-muted tabular-nums">{{ pageList(k.pages) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (error()) {
        <p class="text-body-sm text-danger" role="alert">{{ error() }}</p>
      }
    </section>
  `,
})
export class SenderValuesStep {
  readonly envelope = input.required<Workspace>();
  /** A key to focus on arrival: a blocking issue's link from Revisar y enviar (FR-05-054). */
  readonly focusKey = input<string | null>(null);

  protected readonly error = signal<string | null>(null);
  private readonly commands = inject(EnvelopeCommands);
  private readonly injector = inject(Injector);

  protected readonly keys = computed(() =>
    senderKeysInOrder(this.envelope().senderFields, this.envelope().documents),
  );
  /** BR-09-10, BR-09-11: why a key's value cannot go on the page, as the server checked it. */
  protected readonly problems = computed(() => {
    const byKey = new Map<string, string>();
    for (const i of this.envelope().sendIssues) {
      if (!i.key) continue;
      if (i.code === 'senderValueDoesNotFit') byKey.set(i.key, translate('senderValue.doesNotFit'));
      if (i.code === 'senderValueUnprintable') {
        byKey.set(i.key, translate('senderValue.unprintable', { caracteres: i.caracteres ?? '' }));
      }
    }
    return byKey;
  });
  protected readonly inputId = senderValueInputId;
  protected readonly pageList = pageList;

  /** The key already focused, so a save that refreshes the rows doesn't move focus again. */
  private focused: string | null = null;

  constructor() {
    effect(() => {
      const key = this.focusKey();
      if (key && key !== this.focused && this.keys().length > 0) {
        this.focused = key;
        // After the rows render; focusing scrolls the input into view.
        afterNextRender(() => document.getElementById(senderValueInputId(key))?.focus(), {
          injector: this.injector,
        });
      }
    });
  }

  /** Saved on change; every placement of the key takes the value (FR-05-052). */
  protected async setValue(key: string, value: string | null): Promise<void> {
    this.error.set(null);
    try {
      await this.commands.setSenderFieldValues(this.envelope().id, [{ key, value }]);
    } catch (error) {
      const m = describeError(error);
      this.error.set(translate(m.key, m.params));
    }
  }
}
