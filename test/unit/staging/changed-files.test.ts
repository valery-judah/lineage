import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Change, RepositoryState } from '../../../src/extension/git/vscode-git';
import {
  type ChangedFile,
  changedFiles,
  discardQuestion,
  stagingFiles,
  stagingLabel,
} from '../../../src/extension/staging/changed-files';

const ROOT = path.join(path.sep, 'repo');

/** A change as VS Code's Git extension reports it; `status` is its Status number. */
function change(file: string, status: number, original = file): Change {
  return {
    uri: { fsPath: path.join(ROOT, file) },
    originalUri: { fsPath: path.join(ROOT, original) },
    status,
  } as unknown as Change;
}

function state(parts: {
  index?: Change[];
  workingTree?: Change[];
  untracked?: Change[];
}): RepositoryState {
  return {
    indexChanges: parts.index ?? [],
    workingTreeChanges: parts.workingTree ?? [],
    untrackedChanges: parts.untracked ?? [],
  } as unknown as RepositoryState;
}

describe('changedFiles', () => {
  it('lists staged files with their status letters, sorted by path', () => {
    const files = changedFiles(
      state({ index: [change('src/b.py', 0), change('a.py', 1), change('c.py', 2)] }),
      ROOT,
      'staged',
    );
    expect(files).toEqual([
      { kind: 'staged', path: 'a.py', status: 'A' },
      { kind: 'staged', path: 'c.py', status: 'D' },
      { kind: 'staged', path: 'src/b.py', status: 'M' },
    ]);
  });

  it('keeps the old path of a renamed file', () => {
    const files = changedFiles(state({ index: [change('new.py', 3, 'old.py')] }), ROOT, 'staged');
    expect(files).toEqual([
      { kind: 'staged', path: 'new.py', previousPath: 'old.py', status: 'R' },
    ]);
  });

  it('lists unstaged and untracked files together, each once', () => {
    const files = changedFiles(
      state({
        workingTree: [change('b.py', 5), change('gone.py', 6), change('b.py', 5)],
        untracked: [change('new.py', 7)],
      }),
      ROOT,
      'unstaged',
    );
    expect(files.map((file) => `${file.status} ${file.path}`)).toEqual([
      'M b.py',
      'D gone.py',
      'U new.py',
    ]);
  });
});

describe('stagingFiles', () => {
  it('puts the staged files first and lists a partly staged file in both groups', () => {
    const files = stagingFiles(
      state({
        index: [change('report.py', 0)],
        workingTree: [change('report.py', 5), change('app.py', 5)],
      }),
      ROOT,
    );
    expect(files.map(stagingLabel)).toEqual([
      'report.py (staged)',
      'app.py (unstaged)',
      'report.py (unstaged)',
    ]);
  });
});

describe('discardQuestion', () => {
  const file = (path: string, status: string): ChangedFile => ({ kind: 'unstaged', path, status });

  it('names one tracked file and says it can’t be undone', () => {
    const question = discardQuestion([file('src/a.py', 'M')]);
    expect(question.message).toBe('Discard the unstaged changes in src/a.py?');
    expect(question.detail).toContain('can’t be undone');
    expect(question.button).toBe('Discard Changes');
  });

  it('asks to delete one untracked file', () => {
    expect(discardQuestion([file('notes.txt', 'U')])).toEqual({
      message: 'Delete the untracked file notes.txt?',
      detail: 'The file moves to the trash.',
      button: 'Delete',
    });
  });

  it('counts the tracked and untracked files of a group', () => {
    const question = discardQuestion([file('a.py', 'M'), file('b.py', 'D'), file('c.txt', 'U')]);
    expect(question.message).toBe('Discard the unstaged changes in 3 files?');
    expect(question.detail).toMatch(/^2 files go back to their staged versions/);
    expect(question.detail).toMatch(/1 untracked file moves to the trash\.$/);
  });
});
