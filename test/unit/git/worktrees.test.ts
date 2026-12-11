import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GitError, GitRunner } from '../../../src/extension/git/runner';
import {
  addWorktree,
  isConflict,
  isInside,
  listWorktrees,
  lockWorktree,
  moveChanges,
  newWorktreePath,
  operationInProgress,
  parseStatus,
  parseWorktrees,
  removeWorktree,
  repairWorktree,
  sameRepository,
  statusLetter,
  unlockWorktree,
  type Worktree,
  worktreeAmong,
  worktreeFiles,
  worktreeGitDir,
} from '../../../src/extension/git/worktrees';

const git = new GitRunner('git');
let base: string;
let root: string;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(cwd: string, ...args: string[]): string {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function commit(cwd: string, file: string, text: string, message: string): string {
  writeFileSync(join(cwd, file), text);
  run(cwd, 'add', '-A');
  run(cwd, 'commit', '-q', '-m', message);
  return run(cwd, 'rev-parse', 'HEAD');
}

function at(name: string): string {
  return join(base, name);
}

function byPath(worktrees: Worktree[], folder: string): Worktree {
  const worktree = worktrees.find((each) => each.path === folder);
  if (!worktree) throw new Error(`No worktree at ${folder}`);
  return worktree;
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lineage-worktrees-')));
  root = at('repo');
  const origin = at('origin.git');
  mkdirSync(root);
  run(base, 'init', '-q', '--bare', '-b', 'main', origin);
  run(root, 'init', '-q', '-b', 'main');
  run(root, 'config', 'user.name', 'Alice Ng');
  run(root, 'config', 'user.email', 'alice@example.com');
  commit(root, 'a.txt', 'one\n', 'First');
  run(root, 'remote', 'add', 'origin', origin);
  run(root, 'push', '-q', '-u', 'origin', 'main');
  // A branch that only the remote has.
  run(root, 'push', '-q', 'origin', 'main:remote-only');
  run(root, 'fetch', '-q', 'origin');

  run(root, 'worktree', 'add', '-q', '-b', 'feature', at('wt-feature'));
  run(root, 'worktree', 'add', '-q', '--detach', at('wt-detached'), 'HEAD');
  run(root, 'worktree', 'add', '-q', '-b', 'locked-br', at('wt-locked'));
  run(root, 'worktree', 'lock', '--reason', 'on a USB\ndrive', at('wt-locked'));
  run(root, 'worktree', 'add', '-q', '-b', 'gone-br', at('wt-gone'));
  rmSync(at('wt-gone'), { recursive: true, force: true });
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('listWorktrees', () => {
  it('lists the main worktree first, then the linked ones with what each has checked out', async () => {
    const worktrees = await listWorktrees(git, root);
    const head = run(root, 'rev-parse', 'HEAD');
    expect(worktrees[0]).toEqual({
      path: root,
      sha: head,
      branch: 'main',
      main: true,
      bare: false,
    });
    expect(byPath(worktrees, at('wt-feature'))).toEqual({
      path: at('wt-feature'),
      sha: head,
      branch: 'feature',
      main: false,
      bare: false,
    });
    expect(byPath(worktrees, at('wt-detached'))).toEqual({
      path: at('wt-detached'),
      sha: head,
      main: false,
      bare: false,
    });
  });

  it('reads a lock reason with a newline, and a missing folder', async () => {
    const worktrees = await listWorktrees(git, root);
    expect(byPath(worktrees, at('wt-locked')).locked).toBe('on a USB\ndrive');
    expect(byPath(worktrees, at('wt-gone')).prunable).toMatch(/non-existent/);
    expect(byPath(worktrees, at('wt-feature')).locked).toBeUndefined();
  });
});

describe('parseWorktrees', () => {
  it('reads the output without -z, unquoting the lock reason', () => {
    const output = [
      'worktree /repo.git',
      'bare',
      '',
      'worktree /work/a b',
      `HEAD ${'1'.repeat(40)}`,
      'branch refs/heads/fix/x',
      'locked "on a USB\\ndrive \\303\\274"',
      '',
      'worktree /work/new',
      `HEAD ${'0'.repeat(40)}`,
      'branch refs/heads/new',
      'locked',
      'prunable gitdir file points to non-existent location',
      '',
    ].join('\n');
    expect(parseWorktrees(output, '\n')).toEqual([
      { path: '/repo.git', main: true, bare: true },
      {
        path: '/work/a b',
        sha: '1'.repeat(40),
        branch: 'fix/x',
        main: false,
        bare: false,
        locked: 'on a USB\ndrive ü',
      },
      {
        path: '/work/new',
        branch: 'new',
        main: false,
        bare: false,
        locked: '',
        prunable: 'gitdir file points to non-existent location',
      },
    ]);
  });

  it('reads the -z output, where a path can have a newline', () => {
    const output = `worktree /a\nb\0HEAD ${'2'.repeat(40)}\0detached\0\0`;
    expect(parseWorktrees(output, '\0')).toEqual([
      { path: '/a\nb', sha: '2'.repeat(40), main: true, bare: false },
    ]);
  });
});

describe('worktreeFiles', () => {
  it('lists staged, unstaged, renamed, deleted, and untracked files', async () => {
    const folder = at('wt-status');
    await addWorktree(git, root, { folder, start: 'main', newBranch: 'status' });
    commit(folder, 'b.txt', 'b\n', 'Add b');
    commit(folder, 'c.txt', 'c\n', 'Add c');
    writeFileSync(join(folder, 'a.txt'), 'staged\n');
    run(folder, 'add', 'a.txt');
    writeFileSync(join(folder, 'a.txt'), 'staged, then more\n');
    run(folder, 'mv', 'b.txt', 'renamed.txt');
    rmSync(join(folder, 'c.txt'));
    mkdirSync(join(folder, 'new'));
    writeFileSync(join(folder, 'new', 'file.txt'), 'new\n');

    const files = await worktreeFiles(git, folder);
    expect(files).toEqual([
      { path: 'a.txt', xy: 'MM' },
      { path: 'c.txt', xy: ' D' },
      { path: 'renamed.txt', previousPath: 'b.txt', xy: 'R ' },
      { path: 'new/file.txt', xy: '??' },
    ]);
    expect(files.map((file) => statusLetter(file.xy))).toEqual(['M', 'D', 'R', 'U']);
  });

  it('reads conflicts and their letters', () => {
    const files = parseStatus('UU both.txt\0AA added.txt\0 M plain.txt\0');
    expect(files.map((file) => [file.path, isConflict(file.xy), statusLetter(file.xy)])).toEqual([
      ['both.txt', true, '!'],
      ['added.txt', true, '!'],
      ['plain.txt', false, 'M'],
    ]);
  });
});

describe('worktreeGitDir and operationInProgress', () => {
  it('finds each worktree’s own Git folder', async () => {
    expect(await worktreeGitDir(root)).toBe(join(root, '.git'));
    expect(await worktreeGitDir(at('wt-feature'))).toBe(
      join(root, '.git', 'worktrees', 'wt-feature'),
    );
    expect(await worktreeGitDir(at('wt-gone'))).toBeUndefined();
  });

  it('tells a merge in progress', async () => {
    const folder = at('wt-merge');
    await addWorktree(git, root, { folder, start: 'main', newBranch: 'merging' });
    const gitDir = (await worktreeGitDir(folder)) as string;
    expect(await operationInProgress(gitDir)).toBeUndefined();
    commit(folder, 'a.txt', 'ours\n', 'Ours');
    run(folder, 'switch', '-q', '-c', 'theirs', 'main');
    commit(folder, 'a.txt', 'theirs\n', 'Theirs');
    run(folder, 'switch', '-q', 'merging');
    expect(() => run(folder, 'merge', '-q', 'theirs')).toThrow();
    expect(await operationInProgress(gitDir)).toBe('merge');
    run(folder, 'merge', '--abort');
    expect(await operationInProgress(gitDir)).toBeUndefined();
  });
});

describe('sameRepository and worktreeAmong', () => {
  const other = () => at('other-repo');
  beforeAll(() => {
    mkdirSync(other());
    run(other(), 'init', '-q', '-b', 'main');
  });

  it('tells worktrees of one repository from another repository', async () => {
    // Another repository's folder inside a worktree isn't the worktree's repository.
    const nested = join(at('wt-feature'), 'nested');
    mkdirSync(nested);
    run(nested, 'init', '-q', '-b', 'main');

    expect(await sameRepository(git, root, root)).toBe(true);
    expect(await sameRepository(git, root, at('wt-feature'))).toBe(true);
    expect(await sameRepository(git, at('wt-detached'), at('wt-feature'))).toBe(true);
    expect(await sameRepository(git, root, other())).toBe(false);
    expect(await sameRepository(git, at('wt-feature'), nested)).toBe(false);
    expect(await sameRepository(git, root, at('wt-gone'))).toBe(false);

    rmSync(nested, { recursive: true, force: true });
  });

  it('finds the worktree that a window has open', async () => {
    const feature = at('wt-feature');
    // A file of the feature worktree is open in the main worktree's window.
    expect(await worktreeAmong(git, [other(), root], feature)).toBe(root);
    // The window has both open as folders.
    expect(await worktreeAmong(git, [root, feature], feature)).toBe(feature);
    expect(await worktreeAmong(git, [other()], feature)).toBeUndefined();
    expect(await worktreeAmong(git, [], feature)).toBeUndefined();
  });
});

describe('addWorktree', () => {
  it('checks out an existing branch, or makes one at a commit', async () => {
    run(root, 'branch', 'existing', 'main');
    await addWorktree(git, root, { folder: at('wt-existing'), start: 'existing' });
    await addWorktree(git, root, { folder: at('wt-made'), start: 'main', newBranch: 'made' });
    const worktrees = await listWorktrees(git, root);
    expect(byPath(worktrees, at('wt-existing')).branch).toBe('existing');
    expect(byPath(worktrees, at('wt-made')).branch).toBe('made');
  });

  it('makes a local branch that tracks a remote one', async () => {
    await addWorktree(git, root, {
      folder: at('wt-remote'),
      start: 'origin/remote-only',
      newBranch: 'remote-only',
    });
    expect(run(at('wt-remote'), 'rev-parse', '--abbrev-ref', 'remote-only@{upstream}')).toBe(
      'origin/remote-only',
    );
  });

  it('fails with Git’s message for a branch checked out elsewhere', async () => {
    await expect(
      addWorktree(git, root, { folder: at('wt-twice'), start: 'feature' }),
    ).rejects.toThrow(GitError);
  });
});

describe('removeWorktree', () => {
  it('needs force for changes, and force twice for a locked worktree', async () => {
    const folder = at('wt-remove');
    await addWorktree(git, root, { folder, start: 'main', newBranch: 'remove-me' });
    writeFileSync(join(folder, 'untracked.txt'), 'x\n');
    await expect(removeWorktree(git, root, folder, 0)).rejects.toThrow(/modified or untracked/);
    await lockWorktree(git, root, folder, '');
    await expect(removeWorktree(git, root, folder, 1)).rejects.toThrow(/locked/);
    await removeWorktree(git, root, folder, 2);
    expect(existsSync(folder)).toBe(false);
    // The branch stays.
    expect(run(root, 'branch', '--list', 'remove-me')).toContain('remove-me');
  });

  it('removes a worktree whose folder is missing from the list', async () => {
    const folder = at('wt-missing');
    await addWorktree(git, root, { folder, start: 'main', newBranch: 'missing' });
    rmSync(folder, { recursive: true, force: true });
    await removeWorktree(git, root, folder, 1);
    const worktrees = await listWorktrees(git, root);
    expect(worktrees.some((worktree) => worktree.path === folder)).toBe(false);
  });
});

describe('lockWorktree and unlockWorktree', () => {
  it('locks with a reason and unlocks', async () => {
    const folder = at('wt-feature');
    await lockWorktree(git, root, folder, 'on a server');
    expect(byPath(await listWorktrees(git, root), folder).locked).toBe('on a server');
    await unlockWorktree(git, root, folder);
    expect(byPath(await listWorktrees(git, root), folder).locked).toBeUndefined();
  });
});

describe('repairWorktree', () => {
  it('links a moved worktree folder again', async () => {
    const folder = at('wt-move');
    await addWorktree(git, root, { folder, start: 'main', newBranch: 'move' });
    renameSync(folder, at('wt-moved'));
    expect(byPath(await listWorktrees(git, root), folder).prunable).toBeDefined();
    await repairWorktree(git, root, at('wt-moved'));
    const moved = byPath(await listWorktrees(git, root), at('wt-moved'));
    expect(moved.branch).toBe('move');
    expect(moved.prunable).toBeUndefined();
  });
});

describe('newWorktreePath', () => {
  it('puts worktrees in a folder next to the main one, numbered when taken', () => {
    const taken = new Set([join('/work', 'repo.worktrees', 'fix-a')]);
    const isTaken = (folder: string) => taken.has(folder);
    expect(newWorktreePath('/work/repo', 'feature', isTaken)).toBe(
      join('/work', 'repo.worktrees', 'feature'),
    );
    expect(newWorktreePath('/work/repo', 'fix/a', isTaken)).toBe(
      join('/work', 'repo.worktrees', 'fix-a-2'),
    );
  });
});

describe('moveChanges', () => {
  it('moves staged, unstaged, and untracked changes, and leaves other stashes alone', async () => {
    const from = at('wt-from');
    const to = at('wt-to');
    await addWorktree(git, root, { folder: from, start: 'main', newBranch: 'from' });
    // A stash that was there before.
    writeFileSync(join(from, 'a.txt'), 'kept in a stash\n');
    run(from, 'stash', 'push', '-q', '-m', 'Older stash');
    const stashesBefore = run(root, 'stash', 'list', '--format=%H');

    writeFileSync(join(from, 'a.txt'), 'staged\n');
    run(from, 'add', 'a.txt');
    writeFileSync(join(from, 'a.txt'), 'staged, then more\n');
    writeFileSync(join(from, 'new.txt'), 'untracked\n');
    const head = run(from, 'rev-parse', 'HEAD');
    await addWorktree(git, root, { folder: to, start: head, newBranch: 'to' });

    expect(await moveChanges(git, from, to, 'to')).toBe(true);
    expect(await worktreeFiles(git, from)).toEqual([]);
    expect(await worktreeFiles(git, to)).toEqual([
      { path: 'a.txt', xy: 'MM' },
      { path: 'new.txt', xy: '??' },
    ]);
    expect(readFileSync(join(to, 'a.txt'), 'utf8')).toBe('staged, then more\n');
    expect(run(to, 'show', ':a.txt')).toBe('staged');
    expect(run(root, 'stash', 'list', '--format=%H')).toBe(stashesBefore);
  });

  it('does nothing without changes', async () => {
    expect(await moveChanges(git, at('wt-feature'), at('wt-detached'), 'x')).toBe(false);
  });
});

describe('isInside', () => {
  it('tells a file in a folder, and the folder itself', () => {
    expect(isInside('/work/repo/src/a.ts', '/work/repo')).toBe(true);
    expect(isInside('/work/repo', '/work/repo')).toBe(true);
    expect(isInside('/work/repo-2/a.ts', '/work/repo')).toBe(false);
    expect(isInside('/work/other', '/work/repo')).toBe(false);
  });
});
