import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { INPUT_CLASS } from '@signatrak/web/ui';
import { TABLE_ADD_CELL } from './table-cells';
import {
  LIMITS,
  validateSenderValue,
  type SenderFieldType,
  type SenderValueIssue,
} from '@signatrak/shared/domain';
import { translate, type MessageKey } from '@signatrak/shared/i18n';

/** What a sender value input needs to know about its key (FR-05-051). */
export interface SenderRules {
  key: string;
  label: string;
  type: string;
  required: boolean;
  placeholder?: string | null;
  maxLength?: number | null;
  multiline?: boolean | null;
  minValue?: number | null;
  maxValue?: number | null;
  decimals?: number | null;
  options?: readonly string[] | null;
}

/** A sender field placement as the queries return it. */
interface Placement extends SenderRules {
  documentId: string;
  page: number;
  x: number;
  y: number;
}

/** One key with every page it is placed on: what "Datos del sobre" lists. */
export type SenderKey<F extends Placement> = F & { pages: number[] };

/**
 * FR-05-053: one entry per key, in document order (document, page, top to
 * bottom, left to right), with the pages each key appears on.
 */
export function senderKeysInOrder<F extends Placement>(
  fields: readonly F[],
  documents: readonly { id: string; order?: number | null }[],
): SenderKey<F>[] {
  const order = new Map(documents.map((d, i) => [d.id, d.order ?? i]));
  const sorted = [...fields].sort(
    (a, b) =>
      (order.get(a.documentId) ?? 0) - (order.get(b.documentId) ?? 0) ||
      a.page - b.page ||
      a.y - b.y ||
      a.x - b.x,
  );
  const byKey = new Map<string, SenderKey<F>>();
  for (const f of sorted) {
    const seen = byKey.get(f.key);
    if (!seen) byKey.set(f.key, { ...f, pages: [f.page] });
    else if (!seen.pages.includes(f.page)) seen.pages.push(f.page);
  }
  return [...byKey.values()];
}

/** "1", "1 y 3", "1, 2 y 3". */
export function pageList(pages: readonly number[]): string {
  const sorted = [...pages].sort((a, b) => a - b).map(String);
  if (sorted.length < 2) return sorted.join('');
  return `${sorted.slice(0, -1).join(', ')} y ${sorted.at(-1)}`;
}

/** The message for a value the field's rules refuse (BR-05-11). */
export function senderValueMessage(issue: SenderValueIssue, rules: SenderRules): string {
  return translate(`senderValue.${issue}` as MessageKey, {
    max:
      issue === 'tooManyDecimals'
        ? (rules.decimals ?? 0)
        : issue === 'tooLong'
          ? (rules.maxLength ?? LIMITS.maxSenderTextLength)
          : (rules.maxValue ?? 0),
    min: rules.minValue ?? 0,
  });
}

/** BR-05-11: the same check the server makes, for a key's rules as the queries return them. */
export function checkSenderValue(rules: SenderRules, raw: string | null | undefined) {
  return validateSenderValue(
    {
      type: rules.type as SenderFieldType,
      maxLength: rules.maxLength ?? null,
      multiline: !!rules.multiline,
      minValue: rules.minValue ?? null,
      maxValue: rules.maxValue ?? null,
      decimals: rules.decimals ?? null,
      options: rules.options ? [...rules.options] : null,
    },
    raw,
  );
}

let nextId = 0;

/** The DOM id of a key's input, for links from the review's blocking issues. */
export const senderValueInputId = (key: string) => `dato-${key}`;

/**
 * One sender value, typed for its field: Texto (one line or several), Fecha,
 * Número or Lista. Checks it as the server will (BR-05-11) and emits the
 * canonical value when it is valid; an invalid entry shows why and is not emitted.
 */
@Component({
  selector: 'st-sender-value',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = rules();
    <div class="flex flex-col gap-1">
      <label [class]="variant() === 'cell' ? 'sr-only' : 'text-label'" [for]="inputId()">
        {{ label() ?? r.label }}
        @if (r.required) {
          <span class="text-ink-muted" aria-hidden="true">*</span>
        }
      </label>
      @switch (r.type) {
        @case ('date') {
          <input
            [class]="control()"
            type="date"
            [id]="inputId()"
            [attr.aria-required]="r.required"
            [value]="draft() ?? ''"
            [attr.aria-invalid]="!!issue()"
            [attr.aria-describedby]="issue() ? inputId() + '-error' : null"
            (change)="commit($any($event.target).value)"
          />
        }
        @case ('number') {
          <input
            [class]="control()"
            inputmode="decimal"
            autocomplete="off"
            [id]="inputId()"
            [attr.aria-required]="r.required"
            [placeholder]="r.placeholder ?? ''"
            [value]="draft() ?? ''"
            [attr.aria-invalid]="!!issue()"
            [attr.aria-describedby]="issue() ? inputId() + '-error' : null"
            (change)="commit($any($event.target).value)"
          />
        }
        @case ('dropdown') {
          <select
            [class]="control()"
            [id]="inputId()"
            [attr.aria-required]="r.required"
            [attr.aria-invalid]="!!issue()"
            (change)="commit($any($event.target).value)"
          >
            <option value="" [selected]="!draft()">{{ chooseLabel }}</option>
            @for (o of r.options ?? []; track o) {
              <option [value]="o" [selected]="o === draft()">{{ o }}</option>
            }
          </select>
        }
        @default {
          @if (r.multiline) {
            <textarea
              [class]="control('multiline')"
              rows="3"
              [id]="inputId()"
              [attr.aria-required]="r.required"
              [attr.maxlength]="r.maxLength ?? maxText"
              [placeholder]="r.placeholder ?? ''"
              [value]="draft() ?? ''"
              [attr.aria-invalid]="!!issue()"
              [attr.aria-describedby]="issue() ? inputId() + '-error' : null"
              (change)="commit($any($event.target).value)"
            ></textarea>
          } @else {
            <input
              [class]="control()"
              autocomplete="off"
              [id]="inputId()"
              [attr.aria-required]="r.required"
              [attr.maxlength]="r.maxLength ?? maxText"
              [placeholder]="r.placeholder ?? ''"
              [value]="draft() ?? ''"
              [attr.aria-invalid]="!!issue()"
              [attr.aria-describedby]="issue() ? inputId() + '-error' : null"
              (change)="commit($any($event.target).value)"
            />
          }
        }
      }
    </div>
    @if (issue(); as message) {
      <p class="mt-1 text-body-sm text-danger" [id]="inputId() + '-error'">{{ message }}</p>
    }
  `,
})
export class SenderValueField {
  readonly rules = input.required<SenderRules>();
  /** The saved value, in canonical form (Número with ".", Fecha as YYYY-MM-DD). */
  readonly value = input<string | null>(null);
  /** Overrides the field's label, e.g. "Valor" in the field editor. */
  readonly label = input<string | null>(null);
  readonly inputId = input<string>(`dato-sin-clave-${nextId++}`);
  /** `cell` sits in a table row (FR-05-060): 40 px and bordered, its label for screen readers only. */
  readonly variant = input<'stacked' | 'cell'>('stacked');
  /** A valid value, canonical, or null when cleared. */
  readonly committed = output<string | null>();
  /** True while the input holds something its rules refuse. */
  readonly refused = output<boolean>();

  protected readonly maxText = LIMITS.maxSenderTextLength;

  protected control(kind: 'line' | 'multiline' = 'line'): string {
    if (this.variant() === 'stacked') return INPUT_CLASS;
    // A table cell is one line tall; a multi-line Texto grows to its rows.
    const cell = `${TABLE_ADD_CELL} aria-[invalid=true]:border-danger`;
    return kind === 'multiline' ? `${cell} h-auto min-h-10 py-2` : cell;
  }
  protected readonly chooseLabel = translate('fields.sender.choose');
  protected readonly draft = signal<string | null>(null);
  private readonly issueCode = signal<SenderValueIssue | null>(null);
  protected readonly issue = computed(() => {
    const code = this.issueCode();
    return code ? senderValueMessage(code, this.rules()) : null;
  });

  constructor() {
    // A new saved value (from the server, or another input of the same key) replaces the entry.
    effect(() => {
      this.draft.set(this.value());
      this.issueCode.set(null);
    });
  }

  protected commit(raw: string): void {
    this.draft.set(raw);
    const checked = checkSenderValue(this.rules(), raw);
    if (!checked.ok) {
      this.issueCode.set(checked.issue);
      this.refused.emit(true);
      return;
    }
    this.issueCode.set(null);
    this.refused.emit(false);
    // Show the value as it will be stored (e.g. "1200" becomes "1200.00").
    this.draft.set(checked.value);
    if (checked.value !== this.value()) this.committed.emit(checked.value);
  }
}
