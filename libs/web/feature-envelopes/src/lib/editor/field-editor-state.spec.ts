import { describe, expect, it } from 'vitest';
import { DEFAULT_FIELD_STYLE } from '@signatrak/shared/domain';
import {
  clampToPage,
  copyStyleToDocument,
  copyToAllPages,
  diffFields,
  duplicateField,
  FieldHistory,
  placeField,
  SENDER,
  fieldGap,
  type EditorField,
} from './field-editor-state';

const LETTER = { width: 612, height: 792 };
const base = { recipientId: 'r1', documentId: 'd1', page: 1 };

describe('field editor state', () => {
  it('FR-03-020/025: places a field centred on the click, in points', () => {
    const f = placeField({ ...base, type: 'signature' }, { x: 300, y: 400 }, LETTER);
    expect(f).toMatchObject({ x: 217.5, y: 371.5, width: 165, height: 57, id: null });
  });

  it('FR-03-022: keeps fields on the page and above the minimum size', () => {
    const f = placeField({ ...base, type: 'signature' }, { x: 600, y: 790 }, LETTER);
    expect(f.x + f.width).toBeLessThanOrEqual(612);
    expect(f.y + f.height).toBeLessThanOrEqual(792);
    expect(clampToPage({ ...f, width: 10, height: 5 }, LETTER)).toMatchObject({
      width: 90,
      height: 30,
    });
  });

  it('FR-03-026: copies initials to every other page, scaled to each page', () => {
    const half = { width: 306, height: 396 };
    const f = placeField({ ...base, type: 'initials' }, { x: 200, y: 300 }, LETTER);
    const copies = copyToAllPages(f, [LETTER, LETTER, half]);
    expect(copies.map((c) => c.page)).toEqual([2, 3]);
    expect(copies[0]).toMatchObject({ x: f.x, y: f.y });
    expect(copies[1].x).toBeCloseTo(f.x / 2, 1);

    // A box in the corner stays on the smaller page.
    const corner = placeField({ ...base, type: 'initials' }, { x: 560, y: 760 }, LETTER);
    const [, small] = copyToAllPages(corner, [LETTER, LETTER, half]);
    expect(small.x + small.width).toBeLessThanOrEqual(half.width);
    expect(small.y + small.height).toBeLessThanOrEqual(half.height);
  });

  it('FR-03-022: undo and redo cover the last 20 actions', () => {
    const h = new FieldHistory([]);
    for (let i = 0; i < 25; i++) {
      h.push([
        ...h.current,
        placeField({ ...base, type: 'text' }, { x: 100, y: 20 + i * 20 }, LETTER),
      ]);
    }
    let undone = 0;
    while (h.canUndo) {
      h.undo();
      undone++;
    }
    expect(undone).toBe(20);
    expect(h.current).toHaveLength(5);
    h.redo();
    expect(h.current).toHaveLength(6);
    h.push([]);
    expect(h.canRedo).toBe(false);
  });

  it('diffs local fields against the last save', () => {
    const saved: EditorField[] = [
      { ...placeField({ ...base, type: 'signature' }, { x: 100, y: 100 }, LETTER), id: 'a' },
      { ...placeField({ ...base, type: 'name' }, { x: 100, y: 200 }, LETTER), id: 'b' },
    ];
    const moved = { ...saved[0], x: saved[0].x + 10 };
    const added = placeField({ ...base, type: 'date_signed' }, { x: 100, y: 300 }, LETTER);
    expect(diffFields(saved, [moved, added])).toEqual({ upserts: [moved, added], deletes: ['b'] });
    expect(diffFields(saved, saved)).toEqual({ upserts: [], deletes: [] });
  });

  it('records server ids in every snapshot so undo keeps them', () => {
    const f = placeField({ ...base, type: 'signature' }, { x: 100, y: 100 }, LETTER);
    const h = new FieldHistory([]);
    h.push([f]);
    h.push([{ ...f, x: 50 }]);
    h.assignSaved(new Map([[f.key, { id: 'srv-1' }]]));
    expect(h.undo()[0].id).toBe('srv-1');
  });

  it('FR-03-015: the fields of a removed signer leave every snapshot, so undo cannot restore them', () => {
    const a = placeField({ ...base, type: 'signature' }, { x: 100, y: 100 }, LETTER);
    const b = placeField(
      { ...base, recipientId: 'r2', type: 'initials' },
      { x: 300, y: 100 },
      LETTER,
    );
    const h = new FieldHistory([]);
    h.push([a]);
    h.push([a, b]);
    h.push([a, { ...b, x: 10 }]);
    h.undo();
    expect(h.retain((f) => f.recipientId !== 'r2')).toEqual([a]);
    expect(h.redo()).toEqual([a]);
    expect(h.undo()).toEqual([a]);
    expect(h.undo()).toEqual([a]);
  });

  it('FR-05-051: a sender field starts unnamed and is not saved until it has a name (and a Lista its options)', () => {
    const at = { x: 200, y: 200 };
    const text = placeField({ ...base, recipientId: SENDER, type: 'text' }, at, LETTER);
    expect(text).toMatchObject({ label: '', senderKey: null, required: true });
    expect(fieldGap(text)).toBe('unnamed');
    expect(fieldGap({ ...text, label: 'Puesto' })).toBeNull();

    const list = placeField({ ...base, recipientId: SENDER, type: 'dropdown' }, at, LETTER);
    expect(fieldGap({ ...list, label: 'Jornada', options: ['Completa'] })).toBe('needsOptions');
    expect(fieldGap({ ...list, label: 'Jornada', options: ['Completa', 'Parcial'] })).toBe(null);
    // A signer Texto is never held back.
    expect(fieldGap(placeField({ ...base, type: 'text' }, at, LETTER))).toBeNull();
  });

  it('FR-03-023: a signer Lista starts labelled "Lista" and waits for its options', () => {
    const list = placeField({ ...base, type: 'dropdown' }, { x: 200, y: 200 }, LETTER);
    expect(list).toMatchObject({ label: 'Lista', options: null });
    expect(fieldGap(list)).toBe('needsOptions');
    expect(fieldGap({ ...list, options: ['Sí', 'No'] })).toBeNull();
  });

  it('FR-05-052: placing a key again copies its settings and keeps its key', () => {
    const puesto: EditorField = {
      ...placeField({ ...base, recipientId: SENDER, type: 'text' }, { x: 200, y: 200 }, LETTER),
      id: 'srv-1',
      label: 'Puesto',
      senderKey: 'puesto',
      maxLength: 80,
      width: 220,
    };
    const again = placeField(
      { ...base, recipientId: SENDER, type: 'text', page: 3 },
      { x: 300, y: 100 },
      LETTER,
      puesto,
    );
    expect(again).toMatchObject({
      id: null,
      page: 3,
      label: 'Puesto',
      senderKey: 'puesto',
      maxLength: 80,
      width: 220,
    });
    expect(again.key).not.toBe(puesto.key);
  });

  it('records the key the server assigned to a new sender field', () => {
    const f = placeField(
      { ...base, recipientId: SENDER, type: 'date' },
      { x: 100, y: 100 },
      LETTER,
    );
    const h = new FieldHistory([]);
    h.push([{ ...f, label: 'Fecha de inicio' }]);
    h.assignSaved(new Map([[f.key, { id: 'srv-2', senderKey: 'fecha-de-inicio' }]]));
    expect(h.current[0]).toMatchObject({ id: 'srv-2', senderKey: 'fecha-de-inicio' });
  });

  it('FR-09-008, AC-09-08: copies a style to the document in one undoable action', () => {
    const at = { x: 300, y: 400 };
    const text = placeField({ ...base, type: 'text' }, at, LETTER);
    const source = {
      ...text,
      key: 'source',
      style: { ...DEFAULT_FIELD_STYLE, colour: 'red' as const, bold: true },
    };
    const name = placeField({ ...base, type: 'name' }, at, LETTER);
    const check = placeField({ ...base, type: 'checkbox' }, at, LETTER);
    const sign = placeField({ ...base, type: 'signature' }, at, LETTER);
    const elsewhere = placeField({ ...base, documentId: 'd2', type: 'text' }, at, LETTER);
    const h = new FieldHistory([source, name, check, sign, elsewhere]);

    const { fields, count } = copyStyleToDocument(h.current, source);
    h.push(fields);
    expect(count).toBe(3);
    expect(h.current.map((f) => f.style)).toEqual([
      source.style,
      source.style,
      { ...DEFAULT_FIELD_STYLE, colour: 'red' }, // a Casilla takes only the colour
      null,
      null,
    ]);
    expect(h.undo().map((f) => f.style)).toEqual([source.style, null, null, null, null]);
  });

  it('FR-09-007, FR-09-010: a style is saved, and a copy keeps it', () => {
    const f = { ...placeField({ ...base, type: 'text' }, { x: 300, y: 400 }, LETTER), id: 'f1' };
    expect(f.style).toBeNull();
    const styled = { ...f, style: { ...DEFAULT_FIELD_STYLE, italic: true } };
    expect(diffFields([f], [styled]).upserts).toEqual([styled]);
    expect(duplicateField(styled, LETTER).style).toEqual(styled.style);
  });
});
