import { Directive } from '@angular/core';

/** The classes `stInput` gives a control, for one that changes look at runtime. */
export const INPUT_CLASS =
  'w-full min-h-11 rounded-sm border border-line-control bg-surface px-3 py-2 text-body text-ink placeholder:text-ink-muted focus-ring disabled:opacity-50 aria-[invalid=true]:border-danger';

/** `<input stInput>`: the design system's text control (44 px, control border, focus ring). */
@Directive({
  selector: 'input[stInput], select[stInput], textarea[stInput]',
  host: { class: INPUT_CLASS },
})
export class InputDirective {}
