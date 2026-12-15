import { describe, expect, it } from 'vitest';
import {
  clampToPage,
  copyToAllPages,
  diffFields,
  FieldHistory,
  placeField,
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
    h.assignIds(new Map([[f.key, 'srv-1']]));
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
});
