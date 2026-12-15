/**
 * The editable tables (Destinatarios, Roles): each cell is its own control,
 * borderless until hovered or focused, 40 px tall; the add row shows borders
 * so it reads as a form.
 */
export const TABLE_CELL =
  'h-10 w-full min-w-0 rounded-sm border border-transparent bg-transparent px-2 text-body-sm text-ink placeholder:text-ink-muted hover:border-line-control focus:border-line-control focus:bg-surface focus-ring';

export const TABLE_ADD_CELL =
  'h-10 w-full min-w-0 rounded-sm border border-line-control bg-surface px-2 text-body-sm text-ink placeholder:text-ink-muted focus-ring';

export const TABLE_ORDER_CELL =
  'h-10 w-14 rounded-sm border border-transparent bg-transparent px-2 text-body-sm text-ink tabular-nums hover:border-line-control focus:border-line-control focus:bg-surface focus-ring';

/** The row's remove button: an icon, red on hover. */
export const TABLE_REMOVE =
  'inline-grid size-10 place-items-center rounded-sm text-ink-muted hover:bg-surface-sunken hover:text-danger focus-ring';

/** The add row's submit button. */
export const TABLE_ADD =
  'inline-grid size-10 place-items-center rounded-sm bg-brand text-on-brand hover:bg-brand-hover focus-ring disabled:opacity-50';
