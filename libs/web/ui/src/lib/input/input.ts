import { Directive } from '@angular/core';

/** `<input stInput>`: the design system's text control (44 px, control border, focus ring). */
@Directive({
  selector: 'input[stInput], select[stInput], textarea[stInput]',
  host: {
    class:
      'w-full min-h-11 rounded-sm border border-line-control bg-surface px-3 py-2 text-body text-ink placeholder:text-ink-muted focus-ring disabled:opacity-50 aria-[invalid=true]:border-danger',
  },
})
export class InputDirective {}
