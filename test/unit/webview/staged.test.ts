import { describe, expect, it } from 'vitest';
import { stagedTag } from '../../../src/webview/changes/staged';

describe('stagedTag', () => {
  it('says how many blocks are staged', () => {
    expect(stagedTag({ blocks: 5, staged: 2, partly: 1 })).toEqual({
      text: '2 of 5 staged',
      title: '2 of 5 changed blocks are staged. 1 block is partly staged.',
    });
    expect(stagedTag({ blocks: 3, staged: 3, partly: 0 })?.text).toBe('staged');
    expect(stagedTag({ blocks: 2, staged: 0, partly: 1 })?.text).toBe('partly staged');
  });

  it('shows nothing when nothing is staged', () => {
    expect(stagedTag({ blocks: 4, staged: 0, partly: 0 })).toBeUndefined();
    expect(stagedTag(null)).toBeUndefined();
  });
});
