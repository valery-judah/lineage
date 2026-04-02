import { Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { mapLine } from '../../../src/webview/diff/lines';
import { blockPoints, insertionAt, lineRangeOf } from '../../../src/webview/merge/merge-layout';

const doc = Text.of(['a', 'b', 'c', 'd']);
/** The position where line `line` (1-based) starts. */
const at = (line: number) => doc.line(line).from;

describe('lineRangeOf', () => {
  it('gives the lines of a block', () => {
    expect(lineRangeOf(doc, at(2), at(4))).toEqual({ start: 1, end: 3 });
    expect(lineRangeOf(doc, at(3), doc.length)).toEqual({ start: 2, end: 4 });
  });

  it('gives where an empty block’s lines would go', () => {
    expect(lineRangeOf(doc, at(3), at(3))).toEqual({ start: 2, end: 2 });
    // After the last line, which has no line break.
    expect(lineRangeOf(doc, doc.length, doc.length)).toEqual({ start: 4, end: 4 });
  });
});

describe('insertionAt', () => {
  it('draws the thin line at the top of the line below', () => {
    expect(insertionAt({ start: 2, end: 2 }, 4)).toEqual({ line: 3, below: false });
  });

  it('draws it at the bottom of the last line after the end', () => {
    expect(insertionAt({ start: 4, end: 4 }, 4)).toEqual({ line: 4, below: true });
  });
});

describe('blockPoints', () => {
  it('matches the lines between blocks one to one, and each block’s ends', () => {
    // Lines 2–3 of the first pane are one line (2) in the second; the second has a line added at 6.
    const points = blockPoints(
      [
        [
          { start: 2, end: 4 },
          { start: 2, end: 3 },
        ],
        [
          { start: 6, end: 6 },
          { start: 5, end: 6 },
        ],
      ],
      [10, 10],
    );
    expect(points).toEqual([
      [0, 0],
      [2, 2],
      [4, 3],
      [6, 5],
      [6, 6],
      [10, 10],
    ]);
    expect(mapLine(points, 'before', 1)).toBe(1);
    expect(mapLine(points, 'before', 5)).toBe(4);
    expect(mapLine(points, 'after', 8)).toBe(8);
  });
});
