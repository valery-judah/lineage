import { describe, expect, it } from 'vitest';
import type { OperationInfo, Version } from '../../../src/protocol/messages';
import {
  capitalize,
  changesTitle,
  conflictsHeadingParts,
  joinFacts,
  lineCountsText,
  operationHeading,
  operationStep,
  parentName,
  plural,
  refLabel,
  renamedFrom,
  SHORT_SHA_LENGTH,
  shortSha,
  sideName,
  splitPath,
  versionLabel,
  versionName,
} from '../../../src/protocol/text';

const sha = '142711ea11308508b9497f4a48b1b9c5c52b5823';

describe('shortSha and refLabel', () => {
  it('cuts a hash to 7 characters', () => {
    expect(SHORT_SHA_LENGTH).toBe(7);
    expect(shortSha(sha)).toBe('142711e');
    expect(shortSha('142711e')).toBe('142711e');
  });

  it('cuts full hashes and keeps names', () => {
    expect(refLabel(sha)).toBe('142711e');
    expect(refLabel('a'.repeat(64))).toBe('aaaaaaa');
    expect(refLabel('feature/search')).toBe('feature/search');
    expect(refLabel('release-2026-12')).toBe('release-2026-12');
    expect(refLabel('HEAD~2')).toBe('HEAD~2');
    expect(refLabel('142711e')).toBe('142711e');
  });
});

describe('plural', () => {
  it('adds "s" to any count but 1', () => {
    expect(plural(0, 'file')).toBe('0 files');
    expect(plural(1, 'file')).toBe('1 file');
    expect(plural(2, 'unsaved file')).toBe('2 unsaved files');
  });

  it('takes the plural of words that need more than "s"', () => {
    expect(plural(1, 'branch', 'branches')).toBe('1 branch');
    expect(plural(3, 'branch', 'branches')).toBe('3 branches');
  });
});

describe('joinFacts', () => {
  it('joins the facts that are there with " · "', () => {
    expect(joinFacts('↑2 ↓1', 'origin/main')).toBe('↑2 ↓1 · origin/main');
    expect(joinFacts('', 'origin/main', undefined, false, null, 'locked')).toBe(
      'origin/main · locked',
    );
    expect(joinFacts()).toBe('');
  });
});

describe('splitPath', () => {
  it('splits the name from its folder', () => {
    expect(splitPath('src/textkit/strings.py')).toEqual({
      name: 'strings.py',
      folder: 'src/textkit',
    });
    expect(splitPath('README.md')).toEqual({ name: 'README.md', folder: '' });
  });
});

describe('renamedFrom and lineCountsText', () => {
  it('names the old file by its name in the same folder, by its path in another', () => {
    expect(renamedFrom('src/textkit/strings.py', 'src/textkit/utils.py')).toBe('utils.py');
    expect(renamedFrom('src/textkit/strings.py', 'lib/utils.py')).toBe('lib/utils.py');
    expect(renamedFrom('strings.py', 'utils.py')).toBe('utils.py');
    expect(renamedFrom('src/strings.py', 'strings.py')).toBe('strings.py');
  });

  it('says line counts in words', () => {
    expect(lineCountsText(12, 3)).toBe('12 lines added, 3 deleted');
    expect(lineCountsText(1, 0)).toBe('1 line added, 0 deleted');
  });
});

const commit: Version = {
  kind: 'commit',
  sha,
  subject: 'Add docstrings',
  author: 'Alice Ng',
  ago: '4 days ago',
};
const main: Version = { kind: 'branch', name: 'main' };

describe('versionName and versionLabel', () => {
  it('names each kind of version', () => {
    expect(versionName(commit)).toBe('142711e');
    expect(versionName(main)).toBe('main');
    expect(versionName({ kind: 'tag', name: 'v1.1.0' })).toBe('v1.1.0');
    expect(versionName({ kind: 'head' })).toBe('HEAD');
    expect(versionName({ kind: 'staged' })).toBe('Staged');
    expect(versionName({ kind: 'workingTree', unsaved: true })).toBe('Working Tree');
    expect(versionName({ kind: 'stash', name: 'stash@{0}' })).toBe('stash@{0}');
    expect(versionName({ kind: 'stash' })).toBe('the stash');
    expect(versionName({ kind: 'parents' })).toBe('each parent');
    expect(versionName({ kind: 'none', reason: 'firstCommit' })).toBe('Nothing (first commit)');
  });

  it('adds the facts it has', () => {
    expect(versionLabel(commit)).toBe('142711e · Add docstrings · Alice Ng, 4 days ago');
    expect(versionLabel({ kind: 'commit', sha, subject: 'Add docstrings' })).toBe(
      '142711e · Add docstrings',
    );
    expect(versionLabel({ kind: 'workingTree', unsaved: true })).toBe('Working Tree · unsaved');
    expect(versionLabel({ kind: 'head', branch: 'main' })).toBe('HEAD · main');
    expect(versionLabel({ kind: 'head', sha })).toBe('HEAD · detached at 142711e');
    expect(versionLabel(main)).toBe('main');
    expect(versionLabel({ kind: 'head', branch: 'main' })).toBe('HEAD · main');
    expect(versionLabel({ kind: 'head' })).toBe('HEAD');
  });
});

describe('changesTitle and parentName', () => {
  it('titles commit, stash, and comparison pages', () => {
    const page = { message: 'x' } as never;
    expect(changesTitle({ commit: page, versions: { before: main, after: commit } })).toBe(
      'Commit 142711e',
    );
    const stash: Version = { kind: 'stash', name: 'stash@{0}' };
    expect(changesTitle({ commit: page, versions: { before: commit, after: stash } })).toBe(
      'stash@{0}',
    );
    expect(changesTitle({ versions: { before: main, after: { kind: 'workingTree' } } })).toBe(
      'main → Working Tree',
    );
  });

  it('names parents', () => {
    expect([0, 1, 5].map(parentName)).toEqual(['first parent', 'second parent', 'parent 6']);
  });
});

describe('conflict headings', () => {
  const picked: Version = { kind: 'commit', sha, subject: 'Add priority field' };
  const operation = (kind: OperationInfo['kind'], other: Version = picked): OperationInfo => ({
    kind,
    current: main,
    other,
  });

  it('words each operation', () => {
    expect(operationHeading(operation('merge', { kind: 'branch', name: 'side' }))).toBe(
      'Merging side into main',
    );
    expect(operationHeading(operation('cherry-pick'))).toBe(
      'Cherry-picking 142711e Add priority field onto main',
    );
    expect(operationHeading(operation('revert'))).toBe('Reverting 142711e Add priority field');
    expect(
      operationHeading({
        kind: 'rebase',
        current: { kind: 'branch', name: 'feature/priority' },
        other: main,
        progress: { done: 1, total: 3 },
      }),
    ).toBe('Rebasing feature/priority onto main');
  });

  it('names a revert’s side by the commit it undoes', () => {
    expect(sideName({ version: picked, undo: true, detail: '' })).toBe('revert of 142711e');
    expect(sideName({ version: main, detail: '' })).toBe('main');
  });

  it('heads conflicts that no operation left', () => {
    const ours = { version: main, detail: 'main, your branch' };
    expect(conflictsHeadingParts({ applied: 'stash', ours }, 2)).toEqual([
      'Applying a stash to ',
      main,
    ]);
    expect(conflictsHeadingParts({ applied: 'changes', ours }, 1)).toEqual(['Conflicted file']);
    expect(conflictsHeadingParts({ applied: 'changes', ours }, 2)).toEqual(['Conflicted files']);
    expect(conflictsHeadingParts({}, 0)).toBeUndefined();
  });

  it('gives a heading’s versions apart from its words, and a rebase’s step apart', () => {
    const branch: Version = { kind: 'branch', name: 'feature/priority' };
    const rebase: OperationInfo = {
      kind: 'rebase',
      current: branch,
      other: main,
      progress: { done: 1, total: 3 },
    };
    expect(conflictsHeadingParts({ operation: rebase }, 1)).toEqual([
      'Rebasing ',
      branch,
      ' onto ',
      main,
    ]);
    expect(operationStep(rebase)).toBe('commit 1 of 3');
    expect(operationStep(operation('cherry-pick'))).toBeUndefined();
    expect(capitalize(operationStep(rebase) ?? '')).toBe('Commit 1 of 3');
  });
});
