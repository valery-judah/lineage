import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import type { DiffViewData } from '../../../src/protocol/messages';
import { layoutPanes, spacersFor } from '../../../src/webview/diff/layout';
import {
  blockPlace,
  diffBlocks,
  endingChanges,
  foldSpan,
  followedInlineLines,
  highlightPieces,
  hunkActionLines,
  hunksOf,
  inlineDoc,
  inlineFolds,
  inlineLines,
  insertionLine,
  isAddedOrDeletedFile,
  keptLines,
  kindSpans,
  lineKinds,
  linesAt,
  lineTerminators,
  mapLine,
  realLineCount,
  rowSelection,
  sideBySideFolds,
  syncPoints,
} from '../../../src/webview/diff/lines';

const set = (...lines: number[]) => new Set(lines);
const pairs = (count: number, offset = 0): [number, number][] =>
  Array.from({ length: count }, (_, i) => [i, i + offset]);

describe('highlightPieces', () => {
  /** Each piece as its text, then "[whole line]" or "[to edge]" when it has that. */
  const pieces = (doc: Text, from: number, to: number, wholeLines = false) =>
    highlightPieces(doc, from, to, wholeLines).map((p) =>
      p.wholeLine
        ? `${doc.sliceString(p.from, p.to)} [whole line]`
        : `${doc.sliceString(p.from, p.to)}${p.toEdge ? ' [to edge]' : ''}`,
    );
  // A docstring: `    s = """A` (0-12), an empty line (13), `    B."""` (14-23).
  const docstring = Text.of(['    s = """A', '', '    B."""']);

  it('colors words inside a line', () => {
    expect(pieces(docstring, 11, 12)).toEqual(['A']);
  });

  it('reaches the right edge where the range goes past a line, and colors lines inside it whole', () => {
    // From "A" to "B.": the empty line is inside the range.
    expect(pieces(docstring, 11, 20)).toEqual(['A [to edge]', ' [whole line]', '    B.']);
  });

  it('colors whole lines edge to edge when asked, indentation aside', () => {
    const lines = Text.of(['a', '    added', 'b']);
    expect(pieces(lines, 6, 11, true)).toEqual(['added [whole line]']);
    // Not whole lines: `"""` follows "B.".
    expect(pieces(docstring, 18, 20, true)).toEqual(['B.']);
  });
});

describe('layoutPanes bars', () => {
  it('puts a bar where code added or removed on the other side would be', () => {
    const before = 'a = f(x)\n';
    const after = 'a = f(x, y)\n';
    const data = {
      before: { text: before },
      after: { text: after },
      result: {
        changes: [{ kind: 'added', after: { start: 7, end: 10 }, anchor: 7 }],
        alignment: [[0, 0]],
      },
    } as unknown as DiffViewData;
    const layouts = layoutPanes(data);
    expect(layouts.before.bars).toEqual([{ at: 7, kind: 'added' }]);
    expect(layouts.after.bars).toEqual([]);
  });
});

describe('lineTerminators', () => {
  it('lists each line ending, with "" for the last line', () => {
    expect(lineTerminators('a\r\nb\nc')).toEqual(['\r\n', '\n', '']);
    expect(lineTerminators('a\n')).toEqual(['\n', '']);
    expect(lineTerminators('')).toEqual(['']);
  });
});

describe('endingChanges', () => {
  const data = (before: string, after: string, alignment: [number, number][]) =>
    ({
      before: { version: { kind: 'head' }, text: before },
      after: { version: { kind: 'workingTree' }, text: after },
      result: { alignment },
    }) as unknown as DiffViewData;

  it('finds aligned lines whose endings differ, including a missing final newline', () => {
    const changes = endingChanges(data('a\r\nb\nc', 'a\nb\nc\n', pairs(3)), {
      ignoreLineEndings: false,
    });
    expect(changes.before).toEqual([
      { line: 0, label: 'CRLF' },
      { line: 2, label: 'No newline' },
    ]);
    expect(changes.after).toEqual([
      { line: 0, label: 'LF' },
      { line: 2, label: 'LF' },
    ]);
  });

  it('is empty when line endings are ignored', () => {
    const changes = endingChanges(data('a\r\n', 'a\n', pairs(1)), { ignoreLineEndings: true });
    expect(changes).toEqual({ before: [], after: [] });
  });
});

describe('foldSpan', () => {
  it('keeps context lines next to changes', () => {
    expect(foldSpan(10, false, false, 3)).toEqual([3, 7]);
    expect(foldSpan(10, true, false, 3)).toEqual([0, 7]);
    expect(foldSpan(10, false, true, 3)).toEqual([3, 10]);
    expect(foldSpan(10, true, true, 3)).toEqual([0, 10]);
  });

  it('hides nothing when too few lines would be hidden', () => {
    expect(foldSpan(8, false, false, 3)).toBeUndefined();
    expect(foldSpan(9, false, false, 3)).toEqual([3, 6]);
  });
});

describe('sideBySideFolds', () => {
  it('hides unchanged runs on both sides, keeping context', () => {
    // 20 aligned lines; line 10 changed on both sides.
    const regions = sideBySideFolds(
      pairs(20),
      { before: set(10), after: set(10) },
      { before: 20, after: 20 },
      2,
    );
    expect(regions).toEqual([
      { before: { from: 0, to: 7 }, after: { from: 0, to: 7 } },
      { before: { from: 13, to: 19 }, after: { from: 13, to: 19 } },
    ]);
  });

  it('breaks runs where the sides are padded', () => {
    // Line 5 was added on the right: before 0-9 ↔ after 0-4, 6-10.
    const alignment: [number, number][] = [
      ...pairs(5),
      ...pairs(5).map(([b, a]): [number, number] => [b + 5, a + 6]),
    ];
    const regions = sideBySideFolds(
      alignment,
      { before: set(), after: set(5) },
      { before: 10, after: 11 },
      1,
    );
    expect(regions).toEqual([
      { before: { from: 0, to: 3 }, after: { from: 0, to: 3 } },
      { before: { from: 6, to: 9 }, after: { from: 7, to: 10 } },
    ]);
  });

  it('hides a file with no visible changes completely', () => {
    expect(
      sideBySideFolds(pairs(5), { before: set(), after: set() }, { before: 5, after: 5 }, 3),
    ).toEqual([{ before: { from: 0, to: 4 }, after: { from: 0, to: 4 } }]);
  });

  it('keeps the lines a line history follows, with context around them', () => {
    const changed = { before: set(15), after: set(15) };
    const kept = keptLines(changed, { before: { start: 5, end: 7 }, after: { start: 5, end: 7 } });
    expect(kept.after).toEqual(set(15, 5, 6));
    // `changed` itself stays as it was: it also decides which lines are colored.
    expect(changed.after).toEqual(set(15));
    expect(sideBySideFolds(pairs(20), kept, { before: 20, after: 20 }, 1)).toEqual([
      { before: { from: 0, to: 3 }, after: { from: 0, to: 3 } },
      { before: { from: 8, to: 13 }, after: { from: 8, to: 13 } },
      { before: { from: 17, to: 19 }, after: { from: 17, to: 19 } },
    ]);
  });
});

describe('linesAt', () => {
  // before: a b c d   after: a B x c d   (b → B, x added)
  const alignment: [number, number][] = [
    [0, 0],
    [2, 3],
    [3, 4],
  ];
  const counts = { before: 4, after: 5 };

  it('pairs aligned lines', () => {
    expect(linesAt(alignment, 'before', 2, counts)).toEqual({ before: 2, after: 3 });
    expect(linesAt(alignment, 'after', 4, counts)).toEqual({ before: 3, after: 4 });
  });

  it('pairs lines inside a changed block by their place in it', () => {
    expect(linesAt(alignment, 'before', 1, counts)).toEqual({ before: 1, after: 1 });
    expect(linesAt(alignment, 'after', 1, counts)).toEqual({ before: 1, after: 1 });
  });

  it('puts an added line with no partner before the next aligned line', () => {
    expect(linesAt(alignment, 'after', 2, counts)).toEqual({ before: 2, after: 2 });
  });
});

describe('inlineLines', () => {
  it('shows unchanged lines once and changed blocks as old lines, then new lines', () => {
    // before: a b c d   after: a B x c d   (b → B, x added)
    const lines = inlineLines(
      [
        [0, 0],
        [1, 1],
        [2, 3],
        [3, 4],
      ],
      { before: set(1), after: set(1, 2) },
      { before: 4, after: 5 },
    );
    expect(lines).toEqual([
      { kind: 'context', before: 0, after: 0 },
      { kind: 'removed', before: 1 },
      { kind: 'added', after: 1 },
      { kind: 'added', after: 2 },
      { kind: 'context', before: 2, after: 3 },
      { kind: 'context', before: 3, after: 4 },
    ]);
  });

  it('shows a block with nothing visible (hidden formatting) as its new version', () => {
    // A call wrapped onto two lines: before line 1 ↔ after lines 1-2, formatting only.
    const lines = inlineLines(
      [
        [0, 0],
        [2, 3],
      ],
      { before: set(), after: set() },
      { before: 3, after: 4 },
    );
    expect(lines.map((line) => line.kind)).toEqual(['context', 'context', 'context', 'context']);
    expect(lines.map((line) => line.after)).toEqual([0, 1, 2, 3]);
  });

  it('handles removed lines at the end', () => {
    expect(
      inlineLines([[0, 0]], { before: set(1), after: set() }, { before: 2, after: 1 }),
    ).toEqual([
      { kind: 'context', before: 0, after: 0 },
      { kind: 'removed', before: 1 },
    ]);
  });
});

describe('inlineFolds', () => {
  it('hides runs of unchanged lines', () => {
    const context = { kind: 'context' as const };
    const lines = [
      ...Array(6).fill(context),
      { kind: 'added' as const },
      ...Array(10).fill(context),
      { kind: 'removed' as const },
      ...Array(2).fill(context),
    ];
    expect(inlineFolds(lines, 2)).toEqual([
      { from: 0, to: 3 },
      { from: 9, to: 14 },
    ]);
  });

  it('keeps the lines a line history follows', () => {
    const lines = [
      ...Array.from({ length: 8 }, (_, i) => ({ kind: 'context' as const, before: i, after: i })),
      { kind: 'removed' as const, before: 8 },
      { kind: 'added' as const, after: 8 },
      ...Array.from({ length: 8 }, (_, i) => ({
        kind: 'context' as const,
        before: i + 9,
        after: i + 9,
      })),
    ];
    // Lines 2-3 and the changed line 8 on both sides; the removed line is the old side's.
    const followed = followedInlineLines(lines, {
      before: { start: 2, end: 9 },
      after: { start: 2, end: 4 },
    });
    expect([...followed]).toEqual([2, 3, 8]);
    expect(inlineFolds(lines, 1, followed)).toEqual([{ from: 11, to: 17 }]);
    expect(inlineFolds(lines, 0, followed)).toEqual([
      { from: 4, to: 7 },
      { from: 10, to: 17 },
    ]);
  });
});

describe('inlineDoc', () => {
  it('builds the text and maps ranges from each side', () => {
    const docs = { before: Text.of(['a', 'old', 'c']), after: Text.of(['a', 'new', 'more', 'c']) };
    const lines = inlineLines(
      [
        [0, 0],
        [2, 3],
      ],
      { before: set(1), after: set(1, 2) },
      { before: 3, after: 4 },
    );
    const inline = inlineDoc(lines, docs);
    expect(inline.doc.toString()).toBe('a\nold\nnew\nmore\nc');
    // "old" on the left: positions 2-5.
    expect(inline.mapRange('before', 2, 5)).toEqual([{ from: 2, to: 5 }]);
    // "new\nmore" on the right: positions 2-10 → two parts, one per line.
    expect(inline.mapRange('after', 2, 10)).toEqual([
      { from: 6, to: 9 },
      { from: 10, to: 14 },
    ]);
    // The left side's "c" isn't shown (the right side's copy is): nothing to map.
    expect(inline.mapRange('before', 6, 7)).toEqual([]);
  });
});

describe('hunksOf', () => {
  it('groups changed lines into blocks', () => {
    const lines = inlineLines(
      [
        [0, 0],
        [2, 3],
        [3, 4],
      ],
      { before: set(1, 3), after: set(1, 2, 4) },
      { before: 4, after: 5 },
    );
    expect(hunksOf(lines)).toEqual([
      { before: [1], after: [1, 2], start: 1 },
      { before: [3], after: [4], start: 5 },
    ]);
  });
});

describe('hunkActionLines', () => {
  it('acts on both ends of moved code together', () => {
    const hunks = [
      { before: [], after: [2, 3] },
      { before: [7], after: [8] },
      { before: [10, 11], after: [] },
    ];
    // The code at after 2-3 came from before 10-11.
    const lines = hunkActionLines(hunks, [{ before: [10, 11], after: [2, 3] }]);
    expect(lines[0]).toEqual({ before: [10, 11], after: [2, 3] });
    expect(lines[1]).toEqual({ before: [7], after: [8] });
    expect(lines[2]).toEqual({ before: [10, 11], after: [2, 3] });
  });
});

describe('rowSelection', () => {
  it('adds the lines shown next to the picked ones', () => {
    // before 0-3 ↔ after 0-3, with after 2 added: before 2 ↔ after 3.
    const alignment: [number, number][] = [
      [0, 0],
      [1, 1],
      [2, 3],
    ];
    const counts = { before: 3, after: 4 };
    expect(rowSelection(alignment, 'after', [1, 2], counts)).toEqual({
      before: [1],
      after: [1, 2],
    });
    expect(rowSelection(alignment, 'before', [2], counts)).toEqual({ before: [2], after: [3] });
  });
});

describe('isAddedOrDeletedFile', () => {
  const side = (missing?: boolean) => ({ text: '', ...(missing && { missing }) });
  const check = (before: boolean, after: boolean) =>
    isAddedOrDeletedFile({ before: side(before), after: side(after) } as DiffViewData);

  it('is true when one version has no file', () => {
    expect(check(true, false)).toBe(true);
    expect(check(false, true)).toBe(true);
  });

  it('is false when both versions have the file, or neither has', () => {
    expect(check(false, false)).toBe(false);
    expect(check(true, true)).toBe(false);
  });
});

describe('lineKinds', () => {
  type TestChange = {
    kind: string;
    before?: [number, number];
    after?: [number, number];
    formatting?: boolean;
  };
  const kindsOf = (
    before: string,
    after: string,
    changes: TestChange[],
    alignment: [number, number][],
  ) => {
    const data = {
      before: { version: { kind: 'head' }, text: before },
      after: { version: { kind: 'workingTree' }, text: after },
      result: {
        alignment,
        changes: changes.map((change) => ({
          kind: change.kind,
          formatting: change.formatting,
          ...(change.before && { before: { start: change.before[0], end: change.before[1] } }),
          ...(change.after && { after: { start: change.after[0], end: change.after[1] } }),
        })),
      },
    } as unknown as DiffViewData;
    const layouts = layoutPanes(data);
    const lineCounts = {
      before: realLineCount(before, layouts.before.doc),
      after: realLineCount(after, layouts.after.doc),
    };
    const kinds = lineKinds(layouts, alignment, { before: [], after: [] }, lineCounts);
    return { before: Object.fromEntries(kinds.before), after: Object.fromEntries(kinds.after) };
  };

  it('colors a block with lines on both sides as changed, and one-sided blocks as added or removed', () => {
    // b → B, and d added after c.
    const kinds = kindsOf(
      'a\nb\nc\n',
      'a\nB\nc\nd\n',
      [
        { kind: 'updated', before: [2, 3], after: [2, 3] },
        { kind: 'added', after: [6, 7] },
      ],
      [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
    );
    expect(kinds).toEqual({ before: { 2: 'changed' }, after: { 2: 'changed', 4: 'added' } });
  });

  it('colors a removed block gray on the old side only', () => {
    const kinds = kindsOf(
      'a\nx\nb\n',
      'a\nb\n',
      [{ kind: 'removed', before: [2, 3] }],
      [
        [0, 0],
        [2, 1],
      ],
    );
    expect(kinds).toEqual({ before: { 2: 'removed' }, after: {} });
  });

  it('colors every line of a block as changed when one line became several', () => {
    const kinds = kindsOf(
      'a\nx\nb\n',
      'a\ny\nz\nb\n',
      [
        { kind: 'updated', before: [2, 3], after: [2, 3] },
        { kind: 'added', after: [4, 5] },
      ],
      [
        [0, 0],
        [2, 3],
      ],
    );
    expect(kinds).toEqual({ before: { 2: 'changed' }, after: { 2: 'changed', 3: 'changed' } });
  });

  it('colors the blank lines of a block too, so the colors match the shape between the sides', () => {
    // "import x" and the two blank lines after it are removed.
    const kinds = kindsOf(
      'import x\n\n\nclass A:\n',
      'class A:\n',
      [{ kind: 'removed', before: [0, 8] }],
      [[3, 0]],
    );
    expect(kinds).toEqual({ before: { 1: 'removed', 2: 'removed', 3: 'removed' }, after: {} });
  });

  it('keeps moved code apart, and leaves formatting changes uncolored', () => {
    const kinds = kindsOf(
      'f\na\nb\n',
      'a\nb\nf\n',
      [
        { kind: 'moved', before: [0, 1], after: [4, 5] },
        { kind: 'updated', before: [2, 3], after: [0, 1], formatting: true },
      ],
      [
        [1, 0],
        [2, 1],
      ],
    );
    expect(kinds).toEqual({ before: { 1: 'moved' }, after: { 3: 'moved' } });
  });
});

describe('kindSpans', () => {
  it('joins neighboring lines of the same kind', () => {
    const kinds = new Map([
      [5, 'changed'],
      [1, 'added'],
      [2, 'added'],
      [4, 'added'],
    ] as const);
    expect(kindSpans(kinds)).toEqual([
      { from: 1, to: 2, kind: 'added' },
      { from: 4, to: 4, kind: 'added' },
      { from: 5, to: 5, kind: 'changed' },
    ]);
  });
});

describe('blockPlace', () => {
  it('puts a control on the block’s first line on a side where it has lines', () => {
    const hunk = { before: [3, 4], after: [3] };
    expect(blockPlace(hunk, 'before', [], 10)).toEqual({ line: 4 });
    expect(blockPlace(hunk, 'after', [], 10)).toEqual({ line: 4 });
  });

  it('puts it on the blank lines drawn in place of a block that only adds lines', () => {
    // After line 0, two lines were added; before line 1 and after line 3 are the same.
    const alignment: [number, number][] = [
      [0, 0],
      [1, 3],
    ];
    const place = blockPlace({ before: [], after: [1, 2] }, 'before', alignment, 3);
    expect(place).toEqual({ spacer: 1 });
    expect(spacersFor(alignment, 3, 5).before).toEqual([{ line: 1, count: 2 }]);
  });

  it('uses the spacer after the last line for a block at the end', () => {
    // "a\n" → "a\nb\n": CodeMirror counts 2 and 3 lines.
    const place = blockPlace({ before: [], after: [1] }, 'before', [[0, 0]], 2);
    expect(place).toEqual({ spacer: 2 });
    expect(spacersFor([[0, 0]], 2, 3).before).toEqual([{ line: 2, count: 1 }]);
  });

  it('works the same way for a block that only removes lines', () => {
    const alignment: [number, number][] = [
      [0, 0],
      [3, 1],
    ];
    expect(blockPlace({ before: [1, 2], after: [] }, 'after', alignment, 3)).toEqual({
      spacer: 1,
    });
  });
});

describe('insertionLine', () => {
  const alignment: [number, number][] = [
    [0, 0],
    [1, 3],
  ];

  it('finds the line on the other side that an unpaired line comes before', () => {
    expect(insertionLine(alignment, 'after', 1, 2)).toBe(1);
    expect(insertionLine(alignment, 'after', 2, 2)).toBe(1);
  });

  it('is past the end after the last aligned line', () => {
    expect(insertionLine(alignment, 'after', 4, 2)).toBe(2);
  });
});

describe('diffBlocks', () => {
  it('gives each block its lines on both sides, empty where it has none', () => {
    const data = {
      before: { version: { kind: 'head' }, text: 'a\nb\nc\n' },
      after: { version: { kind: 'workingTree' }, text: 'a\nB\nc\nd\n' },
      result: {
        alignment: [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
        changes: [
          { kind: 'updated', before: { start: 2, end: 3 }, after: { start: 2, end: 3 } },
          { kind: 'added', after: { start: 6, end: 7 } },
        ],
      },
    } as unknown as DiffViewData;
    const layouts = layoutPanes(data);
    const blocks = diffBlocks(
      layouts,
      data.result.alignment,
      { before: [], after: [] },
      { before: 3, after: 4 },
    );
    expect(blocks).toEqual([
      { kind: 'changed', before: { start: 1, end: 2 }, after: { start: 1, end: 2 } },
      { kind: 'added', before: { start: 3, end: 3 }, after: { start: 3, end: 4 } },
    ]);
  });

  it('calls a block changed when its other side has only a blank line, as PyCharm does', () => {
    // "x" is removed, and a blank line takes its place.
    const data = {
      before: { version: { kind: 'head' }, text: 'a\nx\nb\n' },
      after: { version: { kind: 'workingTree' }, text: 'a\n\nb\n' },
      result: {
        alignment: [
          [0, 0],
          [2, 2],
        ],
        changes: [{ kind: 'removed', before: { start: 2, end: 3 } }],
      },
    } as unknown as DiffViewData;
    const layouts = layoutPanes(data);
    const args = [
      layouts,
      data.result.alignment,
      { before: [], after: [] },
      { before: 3, after: 3 },
    ] as const;
    expect(diffBlocks(...args)).toEqual([
      { kind: 'changed', before: { start: 1, end: 2 }, after: { start: 1, end: 2 } },
    ]);
    const kinds = lineKinds(...args);
    expect([...kinds.before, ...kinds.after]).toEqual([
      [2, 'changed'],
      [2, 'changed'],
    ]);
  });

  it('calls a block changed when a line keeps code of its own next to code that moved out', () => {
    // `a * b` moved into a new variable: the old line keeps `return round(… - d)`.
    const data = {
      before: { version: { kind: 'head' }, text: 'return round(a * b - d)\n' },
      after: { version: { kind: 'workingTree' }, text: 't = a * b\nreturn round(t - d)\n' },
      result: {
        alignment: [[0, 1]],
        changes: [
          { kind: 'moved', before: { start: 13, end: 18 }, after: { start: 4, end: 9 } },
          { kind: 'added', after: { start: 0, end: 4 } },
          { kind: 'added', after: { start: 23, end: 24 } },
        ],
      },
    } as unknown as DiffViewData;
    const args = [
      layoutPanes(data),
      data.result.alignment,
      { before: [], after: [] },
      { before: 1, after: 2 },
    ] as const;
    expect(diffBlocks(...args)).toEqual([
      { kind: 'changed', before: { start: 0, end: 1 }, after: { start: 0, end: 2 } },
    ]);
    expect(lineKinds(...args).before.get(1)).toBe('changed');
  });

  it('keeps a line that moved whole as moved, with the ";" at its end', () => {
    const data = {
      before: { version: { kind: 'head' }, text: 'a: string;\nb: number;\n' },
      after: { version: { kind: 'workingTree' }, text: 'b: number;\na: string;\n' },
      result: {
        alignment: [[0, 1]],
        changes: [{ kind: 'moved', before: { start: 11, end: 20 }, after: { start: 0, end: 9 } }],
      },
    } as unknown as DiffViewData;
    const blocks = diffBlocks(
      layoutPanes(data),
      data.result.alignment,
      { before: [], after: [] },
      { before: 2, after: 2 },
    );
    expect(blocks.map((block) => block.kind)).toEqual(['moved', 'moved']);
  });
});

describe('syncPoints and mapLine', () => {
  // Two lines added after line 0; then one line removed after the next aligned line.
  const alignment: [number, number][] = [
    [0, 0],
    [1, 3],
    [3, 4],
  ];
  const points = syncPoints(alignment, { before: 4, after: 5 });

  it('lists where the sides line up, ending together', () => {
    expect(points).toEqual([
      [0, 0],
      [1, 1],
      [1, 3],
      [2, 4],
      [3, 4],
      [4, 5],
    ]);
  });

  it('maps aligned lines to each other and spreads the rest evenly', () => {
    expect(mapLine(points, 'before', 0.5)).toBe(0.5);
    expect(mapLine(points, 'after', 3.5)).toBe(1.5);
    expect(mapLine(points, 'before', 3.5)).toBe(4.5);
  });

  it('passes over a block the other side doesn’t have', () => {
    // The added lines (after 1–3) all map to where they'd go on the old side.
    expect(mapLine(points, 'after', 1.5)).toBe(1);
    expect(mapLine(points, 'after', 2.9)).toBe(1);
    // From the old side, the line before the gap ends there, and the next one starts after it.
    expect(mapLine(points, 'before', 1)).toBe(3);
    // The removed line (before 2) maps to the top of after line 4.
    expect(mapLine(points, 'before', 2.5)).toBe(4);
  });

  it('carries on past the ends', () => {
    expect(mapLine(points, 'before', 6)).toBe(7);
  });
});
