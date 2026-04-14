import { describe, expect, it } from 'vitest';
import type { ListedFile } from '../../../src/protocol/messages';
import { commitButton, commitCounts } from '../../../src/webview/changes-list/commit-button';

const file = (kind: ListedFile['kind'], path: string, status = 'M'): ListedFile => ({
  kind,
  path,
  status,
});
const lastCommit = { sha: '142711ea11308508b9497f4a48b1b9c5c52b5823', subject: 'Add docstrings' };
const counts = (staged: number, all: number, selected = 0) => ({ staged, all, selected });
/** "staged: Commit", with what it says on hover below. */
const shown = (
  numbers: ReturnType<typeof counts>,
  { amend = false, trackedOnly = false, branch = 'main' } = {},
) => {
  const { scope, label, title } = commitButton(numbers, { trackedOnly, branch, lastCommit }, amend);
  return [`${scope}: ${label}`, title];
};

describe('commitButton', () => {
  it('commits the staged files when there are any, whatever is selected', () => {
    expect(shown(counts(2, 5))).toEqual(['staged: Commit', 'Commit 2 staged files on main']);
    expect(shown(counts(1, 5, 3))).toEqual(['staged: Commit', 'Commit 1 staged file on main']);
  });

  it('commits several selected files when nothing is staged', () => {
    expect(shown(counts(0, 5, 3))).toEqual([
      'selected: Commit 3 Selected Files',
      'Commit only the 3 selected files on main',
    ]);
  });

  it('commits every change when nothing is staged and at most one file is selected', () => {
    const title = 'Commit all 5 changed files on main; nothing is staged';
    expect(shown(counts(0, 5))).toEqual(['all: Commit All', title]);
    expect(shown(counts(0, 5, 1))).toEqual(['all: Commit All', title]);
    expect(shown(counts(0, 1))[1]).toBe('Commit 1 changed file on main; nothing is staged');
    expect(shown(counts(0, 4), { trackedOnly: true })).toEqual([
      'all: Commit All Tracked',
      'Commit all 4 changed, tracked files on main; nothing is staged',
    ]);
  });

  it('has nothing to press without changes', () => {
    expect(shown(counts(0, 0))).toEqual(['undefined: Commit', 'No staged or unstaged changes']);
  });

  it('amends with the staged or selected files, or only the message', () => {
    const amend = { amend: true };
    expect(shown(counts(2, 5, 3), amend)).toEqual([
      'staged: Amend Commit',
      'Put 2 staged files in the commit 142711e',
    ]);
    expect(shown(counts(0, 5, 3), amend)).toEqual([
      'selected: Amend with 3 Selected Files',
      'Put only the 3 selected files in the commit 142711e',
    ]);
    const message = 'Change only the message of the commit 142711e; nothing is staged';
    expect(shown(counts(0, 5), amend)).toEqual(['message: Amend Message', message]);
    expect(shown(counts(0, 0), amend)).toEqual(['message: Amend Message', message]);
  });
});

describe('commitCounts', () => {
  const files = [
    file('staged', 'a.ts'),
    file('unstaged', 'a.ts'),
    file('unstaged', 'b.ts'),
    file('unstaged', 'new.ts', 'U'),
  ];

  it('counts a partly staged file once', () => {
    const selected = new Set(['staged:a.ts', 'unstaged:a.ts', 'unstaged:b.ts']);
    expect(commitCounts(files, selected, false)).toEqual({ staged: 1, all: 3, selected: 2 });
  });

  it('leaves out untracked files when Commit All does', () => {
    expect(commitCounts(files, new Set(), true)).toEqual({ staged: 1, all: 2, selected: 0 });
  });
});
