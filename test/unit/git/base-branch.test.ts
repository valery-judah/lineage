import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changesSinceBase, findBaseBranch } from '../../../src/extension/git/base-branch';
import { GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let base: string;
let root: string;
let worktree: string;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(cwd: string, ...args: string[]): string {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function write(cwd: string, file: string, content: string | Buffer): void {
  mkdirSync(dirname(join(cwd, file)), { recursive: true });
  writeFileSync(join(cwd, file), content);
}

function commit(cwd: string, file: string, text: string): string {
  write(cwd, file, text);
  run(cwd, 'add', '-A');
  run(cwd, 'commit', '-q', '-m', `Change ${file}`);
  return run(cwd, 'rev-parse', 'HEAD');
}

/** Makes "origin" from the repository as it is now, with main tracking origin/main. */
function addOrigin(): string {
  const origin = join(base, 'origin.git');
  run(base, 'clone', '-q', '--bare', root, origin);
  run(root, 'remote', 'add', 'origin', origin);
  run(root, 'fetch', '-q', 'origin');
  run(root, 'remote', 'set-head', 'origin', 'main');
  run(root, 'branch', '-q', '-u', 'origin/main', 'main');
  return origin;
}

beforeEach(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lineage-base-branch-')));
  root = join(base, 'repo');
  worktree = join(base, 'wt');
  mkdirSync(root);
  run(root, 'init', '-q', '-b', 'main');
  run(root, 'config', 'user.name', 'Alice Ng');
  run(root, 'config', 'user.email', 'alice@example.com');
  commit(root, 'a.txt', 'one\n');
  commit(root, 'b.txt', 'one\ntwo\n');
  run(root, 'worktree', 'add', '-q', '-b', 'feature', worktree);
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

const MAIN = { name: 'main', ref: 'refs/heads/main', branch: 'main' };

describe('findBaseBranch', () => {
  it('finds main, or master, without a remote', async () => {
    expect(await findBaseBranch(git, worktree)).toEqual(MAIN);
    run(root, 'branch', '-m', 'main', 'master');
    expect(await findBaseBranch(git, worktree)).toMatchObject({ name: 'master' });
    run(root, 'branch', '-m', 'master', 'trunk');
    expect(await findBaseBranch(git, worktree)).toBeUndefined();
  });

  it('takes the branch origin’s HEAD points to', async () => {
    run(root, 'branch', 'develop');
    const origin = addOrigin();
    expect(await findBaseBranch(git, worktree)).toEqual(MAIN);
    run(origin, 'symbolic-ref', 'HEAD', 'refs/heads/develop');
    run(root, 'remote', 'set-head', 'origin', 'develop');
    expect(await findBaseBranch(git, worktree)).toMatchObject({ name: 'develop' });
    // The local main isn't the default branch, so it doesn't stand in for a missing develop.
    run(root, 'branch', '-D', 'develop');
    expect(await findBaseBranch(git, worktree)).toEqual({
      name: 'origin/develop',
      ref: 'refs/remotes/origin/develop',
      branch: 'develop',
    });
  });

  it('takes the upstream branch when the local one is only behind it', async () => {
    addOrigin();
    commit(root, 'a.txt', 'pushed\n');
    run(root, 'push', '-q', 'origin', 'main');
    run(root, 'reset', '-q', '--hard', 'HEAD~1');
    expect(await findBaseBranch(git, worktree)).toEqual({
      name: 'origin/main',
      ref: 'refs/remotes/origin/main',
      branch: 'main',
    });
    // With commits of its own, the local branch is the base.
    commit(root, 'b.txt', 'mine\n');
    expect(await findBaseBranch(git, worktree)).toEqual(MAIN);
  });

  it('takes the branch the setting names, and no other when it’s missing', async () => {
    addOrigin();
    run(root, 'branch', 'release/2');
    expect(await findBaseBranch(git, worktree, 'release/2')).toEqual({
      name: 'release/2',
      ref: 'refs/heads/release/2',
      branch: 'release/2',
    });
    expect(await findBaseBranch(git, worktree, 'origin/main')).toMatchObject({
      name: 'origin/main',
      branch: 'main',
    });
    expect(await findBaseBranch(git, worktree, 'gone')).toBeUndefined();
    expect(await findBaseBranch(git, worktree, '--all')).toBeUndefined();
  });
});

describe('changesSinceBase', () => {
  it('finds nothing on a branch that is level with the base', async () => {
    expect(await changesSinceBase(git, worktree, MAIN)).toEqual({
      from: 'main',
      ahead: 0,
      behind: 0,
      files: [],
    });
  });

  it('lists committed, uncommitted, and untracked files together', async () => {
    commit(worktree, 'a.txt', 'one\nmore\n');
    commit(worktree, 'c.txt', 'new\n');
    write(worktree, 'b.txt', 'one\nTWO\n');
    write(worktree, 'c.txt', 'new\nagain\n');
    write(worktree, 'dir/d.txt', 'x\ny');
    write(worktree, 'e.bin', Buffer.from([1, 0, 2]));
    const since = await changesSinceBase(git, worktree, MAIN);
    expect(since).toMatchObject({ from: 'main', ahead: 2, behind: 0 });
    expect(since.files).toEqual([
      { status: 'M', path: 'a.txt', added: 1, deleted: 0 },
      { status: 'M', path: 'b.txt', added: 1, deleted: 1, state: 'uncommitted' },
      { status: 'A', path: 'c.txt', added: 2, deleted: 0, state: 'uncommitted' },
      { status: 'U', path: 'dir/d.txt', added: 2, deleted: 0, state: 'uncommitted' },
      { status: 'U', path: 'e.bin', state: 'uncommitted' },
    ]);
  });

  it('tells conflicted files apart', async () => {
    commit(worktree, 'a.txt', 'feature\n');
    commit(root, 'a.txt', 'main\n');
    expect(() => run(worktree, 'merge', '-q', 'main')).toThrow();
    const { files } = await changesSinceBase(git, worktree, MAIN);
    expect(files).toMatchObject([{ status: 'M', path: 'a.txt', state: 'conflict' }]);
  });

  it('compares with where the branch left the base, not with the base’s later commits', async () => {
    const fork = run(root, 'rev-parse', 'main');
    commit(worktree, 'a.txt', 'feature\n');
    commit(root, 'b.txt', 'later\n');
    commit(root, 'z.txt', 'later\n');
    const since = await changesSinceBase(git, worktree, MAIN);
    expect(since).toMatchObject({ from: fork, ahead: 1, behind: 2 });
    expect(since.files.map((file) => file.path)).toEqual(['a.txt']);
  });

  it('leaves out a file whose uncommitted edits undo the branch’s change', async () => {
    commit(worktree, 'a.txt', 'feature\n');
    write(worktree, 'a.txt', 'one\n');
    expect((await changesSinceBase(git, worktree, MAIN)).files).toEqual([]);
  });

  it('lists a file once when it’s out of the index but still on disk', async () => {
    run(worktree, 'rm', '-q', '--cached', 'a.txt');
    const { files } = await changesSinceBase(git, worktree, MAIN);
    expect(files.map((file) => file.path)).toEqual(['a.txt']);
  });

  it('leaves out the folder of a repository inside the worktree', async () => {
    run(root, 'worktree', 'add', '-q', '--detach', join(worktree, 'nested'), 'main');
    expect((await changesSinceBase(git, worktree, MAIN)).files).toEqual([]);
  });

  it('works with a detached HEAD and with no common commit', async () => {
    run(worktree, 'checkout', '-q', '--detach');
    commit(worktree, 'a.txt', 'detached\n');
    expect(await changesSinceBase(git, worktree, MAIN)).toMatchObject({ ahead: 1, behind: 0 });
    run(worktree, 'checkout', '-q', '--orphan', 'lone');
    commit(worktree, 'a.txt', 'lone\n');
    const since = await changesSinceBase(git, worktree, MAIN);
    expect(since).toMatchObject({ from: 'main', ahead: 1, behind: 2 });
    expect(since.files.map((file) => file.path)).toEqual(['a.txt']);
  });
});
