import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GitRunner } from '../../../src/extension/git/runner';
import {
  parseDiffHunks,
  stagedCount,
  stagedCounts,
} from '../../../src/extension/staging/staged-blocks';
import { readStagedCounts } from '../../../src/extension/staging/staged-files';

describe('parseDiffHunks', () => {
  it('reads hunks by path, skipping lines that look like headers', () => {
    const output = [
      'diff --git a/a.py b/a.py',
      'index 1..2 100644',
      '--- a/a.py',
      '+++ b/a.py',
      '@@ -2 +2 @@ def f():',
      '--- not a header',
      '+++ not a header either',
      '@@ -10,0 +11,2 @@',
      '+x',
      '+y',
      'diff --git a/gone.py b/gone.py',
      'deleted file mode 100644',
      '--- a/gone.py',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      '-a',
      '-b',
      'diff --git "a/sp\\303\\244ce.txt" "b/sp\\303\\244ce.txt"',
      '--- "a/sp\\303\\244ce.txt"',
      '+++ "b/sp\\303\\244ce.txt"',
      '@@ -1 +1 @@',
      '-old',
      '\\ No newline at end of file',
      '+new',
      'diff --git a/logo.png b/logo.png',
      'Binary files a/logo.png and b/logo.png differ',
    ].join('\n');
    const hunks = parseDiffHunks(output);
    expect([...hunks.keys()]).toEqual(['a.py', 'gone.py', 'späce.txt']);
    expect(hunks.get('a.py')).toEqual([
      { oldStart: 2, oldCount: 1, newStart: 2, newCount: 1 },
      { oldStart: 10, oldCount: 0, newStart: 11, newCount: 2 },
    ]);
    expect(hunks.get('gone.py')).toEqual([{ oldStart: 1, oldCount: 2, newStart: 0, newCount: 0 }]);
  });
});

describe('stagedCount', () => {
  const block = (oldStart: number, oldCount: number, newStart: number, newCount: number) => ({
    oldStart,
    oldCount,
    newStart,
    newCount,
  });

  it('sorts blocks into staged, partly staged, and unstaged', () => {
    const blocks = [block(2, 1, 2, 1), block(5, 2, 5, 2), block(9, 0, 10, 1)];
    // Block 1 is staged; block 2 has a staged and an unstaged line; block 3 isn't staged.
    const staged = [block(2, 1, 2, 1), block(5, 1, 5, 1)];
    const unstaged = [block(6, 1, 6, 1), block(9, 0, 10, 1)];
    expect(stagedCount(blocks, staged, unstaged)).toEqual({ blocks: 3, staged: 1, partly: 1 });
  });

  it('matches deletions by where they were', () => {
    // HEAD lines 4–5 deleted: staged, so the index no longer has them.
    expect(stagedCount([block(4, 2, 3, 0)], [block(4, 2, 3, 0)], [])).toEqual({
      blocks: 1,
      staged: 1,
      partly: 0,
    });
    // The same deletion, not staged: it's between working tree lines 3 and 4.
    expect(stagedCount([block(4, 2, 3, 0)], [], [block(4, 2, 3, 0)])).toEqual({
      blocks: 1,
      staged: 0,
      partly: 0,
    });
  });
});

describe('readStagedCounts', () => {
  const git = new GitRunner('git');
  let root: string;
  const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;
  const run = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: devNull,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Alice Ng',
        GIT_AUTHOR_EMAIL: 'alice@example.com',
        GIT_COMMITTER_NAME: 'Alice Ng',
        GIT_COMMITTER_EMAIL: 'alice@example.com',
      },
    });
  const lines = (...values: string[]) => `${values.join('\n')}\n`;

  beforeAll(() => {
    process.env.GIT_CONFIG_GLOBAL = devNull;
    root = mkdtempSync(join(tmpdir(), 'lineage-staged-'));
    run('init', '-q', '-b', 'main');
    writeFileSync(join(root, 'a.txt'), lines('1', '2', '3', '4', '5', '6', '7', '8', '9', '10'));
    writeFileSync(join(root, 'b.txt'), 'b\n');
    run('add', '-A');
    run('commit', '-q', '-m', 'Base');
    // Staged: line 2 changed, and one of the two lines of the block at 5–6.
    writeFileSync(
      join(root, 'a.txt'),
      lines('1', 'two', '3', '4', 'five', '6', '7', '8', '9', '10'),
    );
    run('add', 'a.txt');
    // The working tree also changes line 6 (same block) and line 9 (a block of its own).
    writeFileSync(
      join(root, 'a.txt'),
      lines('1', 'two', '3', '4', 'five', 'six', '7', '8', 'nine', '10'),
    );
    writeFileSync(join(root, 'b.txt'), 'b changed\n');
    writeFileSync(join(root, 'new.txt'), 'untracked\n');
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
    if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
  });

  it('counts the staged blocks of each changed file', async () => {
    const counts = await readStagedCounts(git, root);
    expect(Object.fromEntries(counts)).toEqual({
      'a.txt': { blocks: 3, staged: 1, partly: 1 },
      'b.txt': { blocks: 1, staged: 0, partly: 0 },
    });
  });

  it('counts a fully staged file', async () => {
    run('add', 'b.txt');
    expect((await readStagedCounts(git, root)).get('b.txt')).toEqual({
      blocks: 1,
      staged: 1,
      partly: 0,
    });
  });

  it('has nothing for a repository without commits', async () => {
    expect(stagedCounts('', '', '').size).toBe(0);
  });
});
