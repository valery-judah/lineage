import { describe, expect, it } from 'vitest';
import { stagedMark } from '../../../src/webview/changes/staged';

describe('stagedMark', () => {
  it('says how many blocks are staged', () => {
    expect(stagedMark({ blocks: 5, staged: 2, partly: 1 })).toEqual({
      mark: '◐',
      title: '2 of 5 changed blocks are staged. 1 block is partly staged.',
    });
    expect(stagedMark({ blocks: 3, staged: 3, partly: 0 })).toEqual({
      mark: '●',
      title: 'All 3 changed blocks are staged.',
    });
    expect(stagedMark({ blocks: 2, staged: 0, partly: 1 })?.mark).toBe('◐');
  });

  it('shows nothing when nothing is staged', () => {
    expect(stagedMark({ blocks: 4, staged: 0, partly: 0 })).toBeUndefined();
    expect(stagedMark(null)).toBeUndefined();
  });
});
