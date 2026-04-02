import { describe, expect, it } from 'vitest';
import type { FileListPosition } from '../../../src/protocol/messages';
import { stepPastEnd } from '../../../src/webview/diff/file-steps';

const middle: FileListPosition = {
  title: 'Commit abc1234',
  index: 2,
  count: 3,
  previousPath: 'src/a.py',
  nextPath: 'src/c.py',
};

describe('stepPastEnd', () => {
  it('first says which file is next, then opens it on a second press', () => {
    expect(stepPastEnd(middle, 1, undefined, true)).toEqual({
      kind: 'note',
      text: 'No more changes in this file. F7 or ↓ again opens c.py (file 3 of 3).',
    });
    expect(stepPastEnd(middle, 1, 1, true)).toEqual({ kind: 'open', direction: 1 });
  });

  it('goes back with Shift+F7, and a note for the other direction does not count', () => {
    expect(stepPastEnd(middle, -1, 1, true)).toEqual({
      kind: 'note',
      text: 'No earlier changes in this file. Shift+F7 or ↑ again opens a.py (file 1 of 3).',
    });
    expect(stepPastEnd(middle, -1, -1, true)).toEqual({ kind: 'open', direction: -1 });
  });

  it('says when there is no file in that direction', () => {
    const last = { ...middle, index: 3 };
    delete last.nextPath;
    expect(stepPastEnd(last, 1, 1, true)).toEqual({
      kind: 'note',
      text: 'No more changes in the last file.',
    });
  });

  it('does nothing outside a list or when turned off', () => {
    expect(stepPastEnd(undefined, 1, 1, true)).toEqual({ kind: 'none' });
    expect(stepPastEnd(middle, 1, 1, false)).toEqual({ kind: 'none' });
  });
});
