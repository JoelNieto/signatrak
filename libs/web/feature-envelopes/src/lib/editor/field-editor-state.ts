import {
  DEFAULT_FIELD_SIZE,
  LIMITS,
  MIN_FIELD_SIZE,
  type FieldType,
} from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';

/** A field as the editor holds it. `id` is null until the server has saved it. */
export interface EditorField {
  /** Stable key for the UI, also for unsaved fields. */
  key: string;
  id: string | null;
  documentId: string;
  recipientId: string;
  type: FieldType;
  /** 1-based */
  page: number;
  /** PDF points from the page's top-left corner (FR-03-025). */
  x: number;
  y: number;
  width: number;
  height: number;
  required: boolean;
  label: string | null;
  placeholder: string | null;
  maxLength: number | null;
}

export interface PageSize {
  width: number;
  height: number;
}

let keySeq = 0;
export const newFieldKey = () => `f${Date.now().toString(36)}${(keySeq++).toString(36)}`;

/** Keeps a field on its page and at least its minimum size (FR-03-022). */
export function clampToPage(field: EditorField, page: PageSize): EditorField {
  const min = MIN_FIELD_SIZE[field.type];
  const width = Math.min(Math.max(field.width, min.width), page.width);
  const height = Math.min(Math.max(field.height, min.height), page.height);
  return {
    ...field,
    width: round(width),
    height: round(height),
    x: round(Math.min(Math.max(field.x, 0), page.width - width)),
    y: round(Math.min(Math.max(field.y, 0), page.height - height)),
  };
}

/** A new field centred where the sender clicked or dropped it (FR-03-020). */
export function placeField(
  input: { type: FieldType; recipientId: string; documentId: string; page: number },
  at: { x: number; y: number },
  page: PageSize,
): EditorField {
  const size = DEFAULT_FIELD_SIZE[input.type];
  return clampToPage(
    {
      key: newFieldKey(),
      id: null,
      ...input,
      x: at.x - size.width / 2,
      y: at.y - size.height / 2,
      width: size.width,
      height: size.height,
      required: true,
      label: input.type === 'text' ? translate('field.type.text') : null,
      placeholder: null,
      maxLength: null,
    },
    page,
  );
}

/** FR-03-022 "duplicar": a copy just below and to the right, kept on the page. */
export function duplicateField(field: EditorField, page: PageSize): EditorField {
  return clampToPage(
    { ...field, key: newFieldKey(), id: null, x: field.x + 12, y: field.y + 12 },
    page,
  );
}

/**
 * FR-03-026 "Agregar a todas las páginas": a copy of an Iniciales field at the
 * same spot on every other page of its document, scaled if pages differ in size.
 */
export function copyToAllPages(field: EditorField, pages: readonly PageSize[]): EditorField[] {
  const source = pages[field.page - 1];
  return pages.flatMap((page, i) => {
    if (i + 1 === field.page) return [];
    const sx = page.width / source.width;
    const sy = page.height / source.height;
    return [
      clampToPage(
        { ...field, key: newFieldKey(), id: null, page: i + 1, x: field.x * sx, y: field.y * sy },
        page,
      ),
    ];
  });
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Undo/redo over whole snapshots, keeping the last 20 actions (FR-03-022). */
export class FieldHistory {
  private past: EditorField[][] = [];
  private future: EditorField[][] = [];

  constructor(
    private present: EditorField[],
    private readonly depth = LIMITS.editorUndoDepth,
  ) {}

  get current(): EditorField[] {
    return this.present;
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.future.length > 0;
  }

  push(next: EditorField[]): EditorField[] {
    this.past = [...this.past, this.present].slice(-this.depth);
    this.future = [];
    this.present = next;
    return next;
  }

  undo(): EditorField[] {
    const previous = this.past.at(-1);
    if (!previous) return this.present;
    this.past = this.past.slice(0, -1);
    this.future = [this.present, ...this.future];
    this.present = previous;
    return previous;
  }

  redo(): EditorField[] {
    const [next, ...rest] = this.future;
    if (!next) return this.present;
    this.past = [...this.past, this.present].slice(-this.depth);
    this.future = rest;
    this.present = next;
    return next;
  }

  /**
   * Fields the server no longer has (their signer was removed or became Copia,
   * FR-03-015): drop them from every snapshot, so undo cannot bring them back.
   */
  retain(keep: (f: EditorField) => boolean): EditorField[] {
    const filter = (list: EditorField[]) => list.filter(keep);
    this.past = this.past.map(filter);
    this.future = this.future.map(filter);
    this.present = filter(this.present);
    return this.present;
  }

  /** Server ids arrived for fields created locally: record them in every snapshot. */
  assignIds(ids: ReadonlyMap<string, string>): void {
    const fill = (list: EditorField[]) =>
      list.map((f) => (f.id === null && ids.has(f.key) ? { ...f, id: ids.get(f.key) ?? null } : f));
    this.past = this.past.map(fill);
    this.future = this.future.map(fill);
    this.present = fill(this.present);
  }
}

const SAVED_PROPS = [
  'documentId',
  'recipientId',
  'type',
  'page',
  'x',
  'y',
  'width',
  'height',
  'required',
  'label',
  'placeholder',
  'maxLength',
] as const;

/**
 * What to send so the server matches `current`, given what it last saved:
 * fields to create or update, and saved ids to delete. Matching is by key.
 */
export function diffFields(
  saved: readonly EditorField[],
  current: readonly EditorField[],
): { upserts: EditorField[]; deletes: string[] } {
  const savedByKey = new Map(saved.map((f) => [f.key, f]));
  const currentIds = new Set(current.map((f) => f.id).filter(Boolean));
  const upserts = current.filter((f) => {
    const before = savedByKey.get(f.key);
    return !before || f.id === null || SAVED_PROPS.some((p) => before[p] !== f[p]);
  });
  const deletes = saved
    .map((f) => f.id)
    .filter((id): id is string => id !== null && !currentIds.has(id));
  return { upserts, deletes };
}
