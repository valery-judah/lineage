import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Branch,
  branchExists,
  deleteBranch,
  listBranches,
  parseBranches,
  parseTrack,
  readBranchRecords,
  renameBranch,
  restoreBranch,
  sortBranches,
  unmergedCommits,
} from '../../../src/extension/git/branches';
import { GitError, GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let base: string;
let root: string;
let worktree: string;
const shas: Record<string, string> = {};
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(cwd: string, date: string, ...args: string[]): string {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Alice Ng',
    GIT_AUTHOR_EMAIL: 'alice@example.com',
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: 'Bob Okafor',
    GIT_COMMITTER_EMAIL: 'bob@example.com',
    GIT_COMMITTER_DATE: date,
  };
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function commit(cwd: string, date: string, file: string, text: string, message: string): string {
  writeFileSync(join(cwd, file), text);
  run(cwd, date, 'add', '-A');
  run(cwd, date, 'commit', '-q', '-m', message);
  return run(cwd, date, 'rev-parse', 'HEAD');
}

function byName(branches: Branch[], name: string): Branch {
  const branch = branches.find((b) => b.name === name);
  if (!branch) throw new Error(`No branch ${name}`);
  return branch;
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lineage-branches-')));
  root = join(base, 'repo');
  worktree = join(base, 'worktree');
  const origin = join(base, 'origin.git');
  const other = join(base, 'other');
  const day = (n: number) => `2025-02-${String(n).padStart(2, '0')}T10:00:00Z`;
  mkdirSync(root);
  run(base, day(1), 'init', '-q', '--bare', '-b', 'main', origin);
  run(root, day(1), 'init', '-q', '-b', 'main');
  shas.first = commit(root, day(1), 'a.txt', 'one\n', 'First');
  run(root, day(1), 'remote', 'add', 'origin', origin);
  run(root, day(1), 'push', '-q', '-u', 'origin', 'main');

  // merged: an old branch at the first commit, without an upstream.
  run(root, day(1), 'branch', 'merged');

  // feature/one: pushed with one commit, then one more that isn't pushed (ahead 1).
  run(root, day(2), 'switch', '-q', '-c', 'feature/one');
  commit(root, day(2), 'b.txt', 'b\n', 'Feature one');
  run(root, day(2), 'push', '-q', '-u', 'origin', 'feature/one');
  shas.featureOne = commit(root, day(3), 'b.txt', 'b2\n', 'Feature one, part two');

  // gone: pushed, then deleted on the remote and pruned.
  run(root, day(4), 'switch', '-q', '-c', 'gone', 'main');
  commit(root, day(4), 'g.txt', 'g\n', 'Gone work');
  run(root, day(4), 'push', '-q', '-u', 'origin', 'gone');
  run(root, day(4), 'push', '-q', 'origin', '--delete', 'gone');
  run(root, day(4), 'fetch', '-q', '--prune', 'origin');

  // local: a commit that no other branch has, without an upstream.
  run(root, day(5), 'switch', '-q', '-c', 'local', 'main');
  shas.local = commit(root, day(5), 'l.txt', 'l\n', 'Local work');

  // fix/a.b+c: a name with dots and regex characters, with an upstream and a setting of its own.
  run(root, day(6), 'switch', '-q', '-c', 'fix/a.b+c', 'main');
  commit(root, day(6), 'f.txt', 'f\n', 'Fix');
  run(root, day(6), 'push', '-q', '-u', 'origin', 'fix/a.b+c');
  run(root, day(6), 'config', 'branch.fix/a.b+c.description', 'A fix');
  // fix/a: shares the start of the name, so its settings must stay when fix/a.b+c is deleted.
  run(root, day(6), 'branch', 'fix/a', 'main');
  run(root, day(6), 'config', 'branch.fix/a.description', 'Another fix');

  // in-worktree: checked out in a second worktree.
  run(root, day(7), 'branch', 'in-worktree', 'main');
  run(root, day(7), 'worktree', 'add', '-q', worktree, 'in-worktree');

  // main: someone else pushes one commit, and two local ones aren't pushed (ahead 2, behind 1).
  run(root, day(8), 'switch', '-q', 'main');
  run(base, day(8), 'clone', '-q', origin, other);
  commit(other, day(8), 'c.txt', 'theirs\n', 'Their change');
  run(other, day(8), 'push', '-q', 'origin', 'main');
  run(root, day(9), 'fetch', '-q', 'origin');
  commit(root, day(9), 'a.txt', 'two\n', 'Second');
  shas.main = commit(root, day(10), 'a.txt', 'three\n', 'Third\n\nWith a body.');
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('listBranches', () => {
  it('lists each branch with its upstream, how far apart they are, and its last commit', async () => {
    const branches = await listBranches(git, root);
    expect(branches.map((b) => b.name)).toEqual([
      'feature/one',
      'fix/a',
      'fix/a.b+c',
      'gone',
      'in-worktree',
      'local',
      'main',
      'merged',
    ]);
    expect(byName(branches, 'main')).toEqual({
      name: 'main',
      sha: shas.main,
      current: true,
      upstream: 'origin/main',
      upstreamRef: 'refs/remotes/origin/main',
      upstreamGone: false,
      ahead: 2,
      behind: 1,
      summary: 'Third',
      author: 'Alice Ng',
      authorTime: Date.parse('2025-02-10T10:00:00Z'),
      committerTime: Date.parse('2025-02-10T10:00:00Z'),
    });
    expect(byName(branches, 'feature/one')).toMatchObject({
      sha: shas.featureOne,
      current: false,
      upstream: 'origin/feature/one',
      upstreamGone: false,
      ahead: 1,
      behind: 0,
    });
    expect(byName(branches, 'gone')).toMatchObject({
      upstream: 'origin/gone',
      upstreamGone: true,
      ahead: 0,
      behind: 0,
    });
    const local = byName(branches, 'local');
    expect(local.upstream).toBeUndefined();
    expect(local.upstreamGone).toBe(false);
  });

  it('names the other worktree that has a branch checked out, but not this one', async () => {
    const branches = await listBranches(git, root);
    expect(realpathSync(byName(branches, 'in-worktree').worktree ?? '')).toBe(worktree);
    expect(byName(branches, 'main').worktree).toBeUndefined();
    expect(byName(branches, 'local').worktree).toBeUndefined();
  });

  it('marks the branch checked out in the worktree it runs in as current', async () => {
    const branches = await listBranches(git, worktree);
    expect(branches.filter((b) => b.current).map((b) => b.name)).toEqual(['in-worktree']);
    expect(realpathSync(byName(branches, 'main').worktree ?? '')).toBe(root);
  });

  it('reads the same text again while nothing changes', async () => {
    expect(await readBranchRecords(git, root)).toBe(await readBranchRecords(git, root));
  });
});

describe('parseBranches', () => {
  it('reads records of NUL-separated fields that end with a NUL and a newline', () => {
    const record = (...fields: string[]) => `${fields.join('\0')}\0\n`;
    const output =
      record(
        'refs/heads/main',
        '*',
        'abc',
        'refs/remotes/origin/main',
        'origin/main',
        'behind 3',
        '/repo',
        'Ann',
        '10',
        '20',
        'Subject: with “quotes”',
      ) + record('refs/heads/topic', ' ', 'def', '', '', '', '', 'Ben', '30', '40', '');
    expect(parseBranches(output)).toEqual([
      {
        name: 'main',
        sha: 'abc',
        current: true,
        upstream: 'origin/main',
        upstreamRef: 'refs/remotes/origin/main',
        upstreamGone: false,
        ahead: 0,
        behind: 3,
        summary: 'Subject: with “quotes”',
        author: 'Ann',
        authorTime: 10_000,
        committerTime: 20_000,
      },
      {
        name: 'topic',
        sha: 'def',
        current: false,
        upstreamGone: false,
        ahead: 0,
        behind: 0,
        summary: '',
        author: 'Ben',
        authorTime: 30_000,
        committerTime: 40_000,
      },
    ]);
    expect(parseBranches('')).toEqual([]);
  });
});

describe('parseTrack', () => {
  it('reads how far a branch is from its upstream', () => {
    expect(parseTrack('')).toEqual({ ahead: 0, behind: 0, gone: false });
    expect(parseTrack('ahead 2')).toEqual({ ahead: 2, behind: 0, gone: false });
    expect(parseTrack('behind 13')).toEqual({ ahead: 0, behind: 13, gone: false });
    expect(parseTrack('ahead 2, behind 1')).toEqual({ ahead: 2, behind: 1, gone: false });
    expect(parseTrack('gone')).toEqual({ ahead: 0, behind: 0, gone: true });
  });
});

describe('sortBranches', () => {
  it('puts the current branch first, then the newest last commit first', async () => {
    const branches = await listBranches(git, root);
    const sorted = sortBranches(branches, (branch) => branch.committerTime);
    // fix/a, in-worktree, and merged are all at the first commit, so they're sorted by name.
    expect(sorted.map((b) => b.name)).toEqual([
      'main',
      'fix/a.b+c',
      'local',
      'gone',
      'feature/one',
      'fix/a',
      'in-worktree',
      'merged',
    ]);
    // The branches given stay in their order.
    expect(branches[0]?.name).toBe('feature/one');
  });
});

describe('branchExists', () => {
  it('finds local branches only', async () => {
    expect(await branchExists(git, root, 'feature/one')).toBe(true);
    expect(await branchExists(git, root, 'origin/main')).toBe(false);
    expect(await branchExists(git, root, 'feature')).toBe(false);
  });
});

describe('unmergedCommits', () => {
  it('counts the commits not on the upstream, or on HEAD without one', async () => {
    const branches = await listBranches(git, root);
    expect(await unmergedCommits(git, root, byName(branches, 'merged'))).toEqual({ count: 0 });
    expect(await unmergedCommits(git, root, byName(branches, 'local'))).toEqual({ count: 1 });
    expect(await unmergedCommits(git, root, byName(branches, 'feature/one'))).toEqual({
      count: 1,
      upstream: 'origin/feature/one',
    });
    // The upstream is gone, so Git compares with HEAD.
    expect(await unmergedCommits(git, root, byName(branches, 'gone'))).toEqual({ count: 1 });
  });
});

describe('deleteBranch and restoreBranch', () => {
  it('deletes a merged branch and brings it back', async () => {
    const deleted = await deleteBranch(git, root, 'merged', false);
    expect(deleted).toEqual({ name: 'merged', sha: shas.first, config: [] });
    expect(await branchExists(git, root, 'merged')).toBe(false);
    await restoreBranch(git, root, deleted);
    expect(run(root, '2025-03-01T10:00:00Z', 'rev-parse', 'refs/heads/merged')).toBe(shas.first);
  });

  it('refuses a branch with unmerged commits unless forced', async () => {
    await expect(deleteBranch(git, root, 'local', false)).rejects.toBeInstanceOf(GitError);
    expect(await branchExists(git, root, 'local')).toBe(true);
    const deleted = await deleteBranch(git, root, 'local', true);
    expect(deleted.sha).toBe(shas.local);
    expect(await branchExists(git, root, 'local')).toBe(false);
    await restoreBranch(git, root, deleted);
    expect(run(root, '2025-03-01T10:00:00Z', 'rev-parse', 'refs/heads/local')).toBe(shas.local);
  });

  it('brings back the upstream and other settings of the branch only', async () => {
    const at = '2025-03-01T10:00:00Z';
    const deleted = await deleteBranch(git, root, 'fix/a.b+c', false);
    expect(deleted.config).toEqual([
      ['branch.fix/a.b+c.remote', 'origin'],
      ['branch.fix/a.b+c.merge', 'refs/heads/fix/a.b+c'],
      ['branch.fix/a.b+c.description', 'A fix'],
    ]);
    expect(run(root, at, 'config', 'branch.fix/a.description')).toBe('Another fix');
    await restoreBranch(git, root, deleted);
    expect(run(root, at, 'rev-parse', '--abbrev-ref', 'fix/a.b+c@{upstream}')).toBe(
      'origin/fix/a.b+c',
    );
    expect(run(root, at, 'config', 'branch.fix/a.b+c.description')).toBe('A fix');
    const branches = await listBranches(git, root);
    expect(byName(branches, 'fix/a.b+c')).toMatchObject({ upstream: 'origin/fix/a.b+c' });
  });

  it('fails to restore a branch whose name is taken again', async () => {
    const deleted = await deleteBranch(git, root, 'merged', false);
    run(root, '2025-03-01T10:00:00Z', 'branch', 'merged', 'main');
    await expect(restoreBranch(git, root, deleted)).rejects.toBeInstanceOf(GitError);
    run(root, '2025-03-01T10:00:00Z', 'branch', '-f', 'merged', deleted.sha);
  });

  it('can’t delete a branch checked out in another worktree', async () => {
    await expect(deleteBranch(git, root, 'in-worktree', true)).rejects.toBeInstanceOf(GitError);
    expect(await branchExists(git, root, 'in-worktree')).toBe(true);
  });
});

describe('renameBranch', () => {
  it('renames a branch and keeps its upstream', async () => {
    const at = '2025-03-01T10:00:00Z';
    await renameBranch(git, root, 'feature/one', 'feature/first');
    expect(await branchExists(git, root, 'feature/one')).toBe(false);
    expect(run(root, at, 'rev-parse', '--abbrev-ref', 'feature/first@{upstream}')).toBe(
      'origin/feature/one',
    );
    await renameBranch(git, root, 'feature/first', 'feature/one');
  });

  it('renames the current branch', async () => {
    await renameBranch(git, root, 'main', 'trunk');
    const branches = await listBranches(git, root);
    expect(branches.find((b) => b.current)?.name).toBe('trunk');
    await renameBranch(git, root, 'trunk', 'main');
  });

  it('fails when the new name is taken', async () => {
    await expect(renameBranch(git, root, 'local', 'merged')).rejects.toBeInstanceOf(GitError);
  });
});
