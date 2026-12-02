import { describe, expect, it } from 'vitest';
import {
  type FileList,
  fileListPosition,
  type ListPlacement,
  openFromList,
} from '../../../src/extension/webviews/file-list';

describe('openFromList', () => {
  it('passes a list that opens the other files with the same function', async () => {
    const shown: { index: number; placement: ListPlacement }[] = [];
    const open = openFromList(
      'Commit abc1234',
      ['a.py', 'b.py', 'c.py'],
      async (index, placement) => {
        shown.push({ index, placement });
      },
    );

    await open(1);
    const first = shown[0] as { index: number; placement: ListPlacement };
    expect(first.index).toBe(1);
    expect(first.placement.start).toBe('first');
    expect(first.placement.fileList).toMatchObject({ title: 'Commit abc1234', index: 1 });

    await first.placement.fileList.open(0, 'last');
    expect(shown[1]?.index).toBe(0);
    expect(shown[1]?.placement.start).toBe('last');
    expect(shown[1]?.placement.fileList.index).toBe(0);
  });
});

describe('fileListPosition', () => {
  const list = (index: number): FileList => ({
    title: 'Unstaged changes',
    paths: ['a.py', 'src/b.py', 'c.py'],
    index,
    open: async () => {},
  });

  it('counts from 1 and names the files before and after', () => {
    expect(fileListPosition(list(1))).toEqual({
      title: 'Unstaged changes',
      index: 2,
      count: 3,
      previousPath: 'a.py',
      nextPath: 'c.py',
    });
  });

  it('has no previous file at the start and no next file at the end', () => {
    expect(fileListPosition(list(0))).not.toHaveProperty('previousPath');
    expect(fileListPosition(list(2))).not.toHaveProperty('nextPath');
  });
});
