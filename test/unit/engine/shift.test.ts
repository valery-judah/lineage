import { describe, expect, it } from 'vitest';
import { diffLines } from '../../../src/engine/line/histogram';
import { shiftHunks } from '../../../src/engine/line/shift';

/** The diff with blocks placed as VS Code places them. */
function diff(before: string[], after: string[]) {
  return shiftHunks(diffLines(before, after), before, after);
}

describe('shiftHunks', () => {
  it('puts blank lines added among blank lines where VS Code puts them', () => {
    const before = ['def a():', '    return 1', '', '', 'def b():', '    return 2'];
    const after = ['def a():', '    return 1', '', '', '', '', 'def b():', '    return 2'];
    // The histogram diff (like Git's) adds lines 5 and 6; VS Code marks lines 4 and 5.
    expect(diffLines(before, after)).toEqual([
      { beforeStart: 4, beforeEnd: 4, afterStart: 4, afterEnd: 6 },
    ]);
    expect(diff(before, after)).toEqual([
      { beforeStart: 3, beforeEnd: 3, afterStart: 3, afterEnd: 5 },
    ]);
  });

  it('moves a block to the edge with the least indentation', () => {
    const before = ['if x:', '    a()', '', '    b()'];
    const after = ['if x:', '    a()', '', '    b()', '', '    b()'];
    // Added at the end, the block's edges are next to indented code on both sides; moved up
    // one line, its top edge sits between "    a()" and a blank line, which is better.
    expect(diff(before, after)).toEqual([
      { beforeStart: 2, beforeEnd: 2, afterStart: 2, afterEnd: 4 },
    ]);
  });

  it('takes the earliest place on a tie', () => {
    const before = ['a', '', 'b'];
    const after = ['a', '', '', '', 'b'];
    expect(diff(before, after)).toEqual([
      { beforeStart: 1, beforeEnd: 1, afterStart: 1, afterEnd: 3 },
    ]);
  });

  it('moves removed blocks the same way', () => {
    const before = ['def a():', '    return 1', '', '', '', '', 'def b():'];
    const after = ['def a():', '    return 1', '', '', 'def b():'];
    expect(diff(before, after)).toEqual([
      { beforeStart: 3, beforeEnd: 5, afterStart: 3, afterEnd: 3 },
    ]);
  });

  it("doesn't move blocks that replace lines", () => {
    const before = ['a', '', 'x', 'b'];
    const after = ['a', '', 'y', '', 'b'];
    expect(diff(before, after)).toEqual(diffLines(before, after));
  });

  it('keeps a line between a block and the hunk before it', () => {
    const before = ['x', '', '', 'y'];
    const after = ['x2', '', '', '', 'y'];
    const changed = { beforeStart: 0, beforeEnd: 1, afterStart: 0, afterEnd: 1 };
    const added = { beforeStart: 3, beforeEnd: 3, afterStart: 3, afterEnd: 4 };
    // The added blank line could move up to line 2, right after the changed "x2", but it stops
    // one line short of it.
    expect(shiftHunks([changed, added], before, after)).toEqual([
      changed,
      { beforeStart: 2, beforeEnd: 2, afterStart: 2, afterEnd: 3 },
    ]);
  });
});
