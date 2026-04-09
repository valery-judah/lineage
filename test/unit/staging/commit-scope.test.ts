import { describe, expect, it } from 'vitest';
import type { ChangedFile } from '../../../src/extension/staging/changed-files';
import {
  fileCount,
  pickedFiles,
  saveQuestion,
  unstagedToCommit,
} from '../../../src/extension/staging/commit-scope';

const staged = (path: string, status = 'M', previousPath?: string): ChangedFile => ({
  kind: 'staged',
  path,
  status,
  ...(previousPath && { previousPath }),
});
const unstaged = (path: string, status = 'M'): ChangedFile => ({ kind: 'unstaged', path, status });

describe('pickedFiles', () => {
  it('takes the staged version of staged files and the file on disk of unstaged ones', () => {
    expect(pickedFiles([staged('a.py'), unstaged('a.py'), unstaged('new.py', 'U')])).toEqual([
      { path: 'a.py', from: 'index' },
      { path: 'a.py', from: 'workingTree' },
      { path: 'new.py', from: 'workingTree' },
    ]);
  });

  it('takes a renamed file’s old path too, but not the original of a copy', () => {
    expect(pickedFiles([staged('b.py', 'R', 'a.py'), staged('d.py', 'C', 'c.py')])).toEqual([
      { path: 'b.py', previousPath: 'a.py', from: 'index' },
      { path: 'd.py', from: 'index' },
    ]);
  });
});

describe('unstagedToCommit', () => {
  it('leaves out untracked files when only tracked ones are wanted', () => {
    const files = [unstaged('a.py'), unstaged('new.py', 'U')];
    expect(unstagedToCommit(files, false)).toEqual(files);
    expect(unstagedToCommit(files, true)).toEqual([unstaged('a.py')]);
  });
});

describe('fileCount', () => {
  it('counts a partly staged file once', () => {
    expect(fileCount([staged('a.py'), unstaged('a.py'), unstaged('b.py')])).toBe(2);
  });
});

describe('saveQuestion', () => {
  it('names one file, and counts several', () => {
    expect(saveQuestion(['src/a.py'])).toEqual({
      message: 'Save src/a.py before committing?',
      detail: 'It has unsaved edits, and Git commits the files on disk.',
    });
    expect(saveQuestion(['a.py', 'b.py']).message).toBe('Save 2 files before committing?');
  });
});
