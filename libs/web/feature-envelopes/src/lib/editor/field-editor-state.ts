import {
  DEFAULT_FIELD_SIZE,
  LIMITS,
  MIN_FIELD_SIZE,
  DEFAULT_FIELD_STYLE,
  fieldStyling,
  type FieldStyle,
  type FieldType,
} from '@signatrak/shared/domain';
import { translate } from '@signatrak/shared/i18n';

/** The assignee that stands for "Remitente (al enviar)": its fields are sender fields (FR-05-050). */
export const SENDER = 'remitente';

/** A sender field's own settings (FR-05-051); signer fields keep the defaults. */
export interface SenderSettings {
  /** FR-05-052: the value's key; null until the server assigns one from the label. */
  senderKey: string | null;
  multiline: boolean;
  minValue: number | null;
  maxValue: number | null;
  decimals: number | null;
  options: readonly string[] | null;
  defaultValue: string | null;
}

export const NO_SENDER_SETTINGS: SenderSettings = {
  senderKey: null,
  multiline: false,
  minValue: null,
  maxValue: null,
  decimals: null,
  options: null,
  defaultValue: null,
};

/** A field as the editor holds it. `id` is null until the server has saved it. */
export interface EditorField extends SenderSettings {
  /** Stable key for the UI, also for unsaved fields. */
  key: string;
  id: string | null;
  documentId: string;
  /** The signer (or role); `SENDER` for a sender field. */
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
  /** FRD-09; null is the default style. Each placement has its own (D6). */
  style: FieldStyle | null;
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

export const isSenderField = (f: Pick<EditorField, 'recipientId'>) => f.recipientId === SENDER;

/**
 * A new field centred where the sender clicked or dropped it (FR-03-020). A
 * sender field starts without a name, so its key comes from the name the sender
 * types (FR-05-052); `like` places an existing sender value again.
 */
export function placeField(
  input: { type: FieldType; recipientId: string; documentId: string; page: number },
  at: { x: number; y: number },
  page: PageSize,
  like?: EditorField,
): EditorField {
  const size = like ? { width: like.width, height: like.height } : DEFAULT_FIELD_SIZE[input.type];
  const sender = input.recipientId === SENDER;
  const settings = like
    ? {
        type: like.type,
        required: like.required,
        label: like.label,
        placeholder: like.placeholder,
        maxLength: like.maxLength,
        senderKey: like.senderKey,
        multiline: like.multiline,
        minValue: like.minValue,
        maxValue: like.maxValue,
        decimals: like.decimals,
        options: like.options,
        defaultValue: like.defaultValue,
      }
    : {
        type: input.type,
        required: true,
        // A Texto or Lista starts with its type as the label the signer reads (FR-03-023).
        label: sender
          ? ''
          : input.type === 'text' || input.type === 'dropdown'
            ? translate(`field.type.${input.type}`)
            : null,
        placeholder: null,
        maxLength: null,
        ...NO_SENDER_SETTINGS,
      };
  return clampToPage(
    {
      key: newFieldKey(),
      id: null,
      ...input,
      ...settings,
      style: null, // FR-09-010
      x: at.x - size.width / 2,
      y: at.y - size.height / 2,
      width: size.width,
      height: size.height,
    },
    page,
  );
}

/**
 * Whether a field can be saved yet: a sender field needs a name (FR-05-051), and
 * any Lista, the signer's too, its options (FR-03-023). Until then it stays in the
 * editor only.
 */
export function fieldGap(f: EditorField): 'unnamed' | 'needsOptions' | null {
  if (isSenderField(f) && !f.label?.trim()) return 'unnamed';
  if (f.type === 'dropdown' && (f.options?.length ?? 0) < LIMITS.minDropdownOptions) {
    return 'needsOptions';
  }
  return null;
}

/** The settings every placement of a sender key shares (BR-05-10). */
export const SHARED_SENDER_PROPS = [
  'type',
  'label',
  'required',
  'placeholder',
  'maxLength',
  'multiline',
  'minValue',
  'maxValue',
  'decimals',
  'options',
  'defaultValue',
] as const;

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

/**
 * FR-09-008: the source's style on every text field of its document; a Casilla
 * takes only the colour. Also says how many fields took it.
 */
export function copyStyleToDocument(
  fields: readonly EditorField[],
  source: EditorField,
): { fields: EditorField[]; count: number } {
  let count = 0;
  const next = fields.map((f) => {
    const styling = fieldStyling(f.type);
    if (f.documentId !== source.documentId || styling === 'none') return f;
    count++;
    if (styling === 'text') return { ...f, style: source.style };
    const colour = source.style?.colour ?? DEFAULT_FIELD_STYLE.colour;
    const plain = colour === DEFAULT_FIELD_STYLE.colour;
    return { ...f, style: plain ? null : { ...DEFAULT_FIELD_STYLE, colour } };
  });
  return { fields: next, count };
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

  /**
   * The server saved fields: record their ids (for fields created locally) and
   * sender keys (assigned from the name) in every snapshot.
   */
  assignSaved(saved: ReadonlyMap<string, { id: string; senderKey?: string }>): void {
    const fill = (list: EditorField[]) => list.map((f) => withSaved(f, saved));
    this.past = this.past.map(fill);
    this.future = this.future.map(fill);
    this.present = fill(this.present);
  }
}

/** A field with what the server returned for it, if anything. */
export function withSaved(
  f: EditorField,
  saved: ReadonlyMap<string, { id: string; senderKey?: string }>,
): EditorField {
  const s = saved.get(f.key);
  if (!s) return f;
  return { ...f, id: f.id ?? s.id, senderKey: s.senderKey ?? f.senderKey };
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
  'style',
  'senderKey',
  'multiline',
  'minValue',
  'maxValue',
  'decimals',
  'options',
  'defaultValue',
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
