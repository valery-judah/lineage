import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Branch } from '../../../src/extension/git/branches';
import { GitRunner } from '../../../src/extension/git/runner';
import type { WindowRecord } from '../../../src/extension/worktrees/window-records';
import {
  loadWorktrees,
  sortWorktrees,
  type WorktreeInfo,
  worktreeDescription,
} from '../../../src/extension/worktrees/worktree-info';

const git = new GitRunner('git');
let base: string;
let root: string;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(cwd: string, ...args: string[]): string {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function at(name: string): string {
  return join(base, name);
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lineage-worktree-info-')));
  root = at('repo');
  mkdirSync(root);
  run(root, 'init', '-q', '-b', 'main');
  run(root, 'config', 'user.name', 'Alice Ng');
  run(root, 'config', 'user.email', 'alice@example.com');
  writeFileSync(join(root, 'a.txt'), 'one\n');
  run(root, 'add', '-A');
  run(root, 'commit', '-q', '-m', 'First');
  for (const name of ['here', 'elsewhere', 'plain', 'counted', 'gone']) {
    run(root, 'worktree', 'add', '-q', '-b', name, at(`wt-${name}`));
  }
  run(root, 'worktree', 'add', '-q', '--detach', at('wt-detached'), 'HEAD');
  writeFileSync(join(at('wt-plain'), 'a.txt'), 'changed\n');
  writeFileSync(join(at('wt-plain'), 'new.txt'), 'new\n');
  rmSync(at('wt-gone'), { recursive: true, force: true });
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('loadWorktrees', () => {
  it('takes changes from the window that has a worktree open, else from git status', async () => {
    const other: WindowRecord = {
      id: 'other',
      pid: 1,
      name: 'Other window',
      updated: Date.now(),
      worktrees: [{ path: at('wt-elsewhere'), changes: 2, unsaved: 1 }],
    };
    const infos = await loadWorktrees({
      git,
      root,
      here: [{ path: at('wt-here'), changes: 5 }],
      windows: [other],
      counted: (folder) => (folder === at('wt-counted') ? 42 : undefined),
    });
    const byName = new Map(infos.map((info) => [info.name, info]));
    expect(byName.get('repo')).toMatchObject({
      missing: false,
      here: false,
      elsewhere: [],
      changes: 0,
      gitDir: join(root, '.git'),
      branch: { name: 'main' },
    });
    expect(byName.get('repo')?.worktree.main).toBe(true);
    expect(byName.get('wt-here')).toMatchObject({ here: true, changes: 5 });
    expect(byName.get('wt-elsewhere')).toMatchObject({
      here: false,
      elsewhere: [{ name: 'Other window', unsaved: 1 }],
      changes: 2,
    });
    expect(byName.get('wt-plain')?.changes).toBe(2);
    expect(byName.get('wt-counted')?.changes).toBe(42);
    expect(byName.get('wt-detached')?.worktree.branch).toBeUndefined();
    const gone = byName.get('wt-gone');
    expect(gone).toMatchObject({ missing: true });
    expect(gone?.changes).toBeUndefined();
    expect(gone?.gitDir).toBeUndefined();
  });
});

function info(name: string, overrides: Partial<WorktreeInfo> = {}): WorktreeInfo {
  return {
    worktree: { path: `/work/${name}`, sha: 'abcdef1234', branch: name, main: false, bare: false },
    name,
    missing: false,
    here: false,
    elsewhere: [],
    ...overrides,
  };
}

function branch(name: string, time: number, overrides: Partial<Branch> = {}): Branch {
  return {
    name,
    sha: 'abcdef1234',
    current: false,
    upstreamGone: false,
    ahead: 0,
    behind: 0,
    summary: '',
    author: '',
    authorTime: time,
    committerTime: time,
    ...overrides,
  };
}

describe('sortWorktrees', () => {
  it('puts this window’s worktrees first, then the main one, then the newest', () => {
    const infos = [
      info('old', { branch: branch('old', 1) }),
      info('new', { branch: branch('new', 3) }),
      info('main', { worktree: { path: '/work/main', main: true, bare: false } }),
      info('here', { here: true, branch: branch('here', 0) }),
      info('detached', { worktree: { path: '/work/detached', main: false, bare: false } }),
    ];
    const sorted = sortWorktrees(infos, (each) => each.authorTime);
    expect(sorted.map((each) => each.name)).toEqual(['here', 'main', 'new', 'old', 'detached']);
  });
});

describe('worktreeDescription', () => {
  it('says the branch, changes, commits to push and pull, and where it’s open', () => {
    expect(
      worktreeDescription(
        info('main', {
          here: true,
          changes: 3,
          branch: branch('main', 0, { upstream: 'origin/main', ahead: 2, behind: 1 }),
        }),
      ),
    ).toBe('main · 3 changed · ↑2 ↓1 · this window');
    expect(
      worktreeDescription(
        info('search', {
          changes: 0,
          operation: 'merge',
          elsewhere: [{ name: 'a', unsaved: 0 }],
        }),
      ),
    ).toBe('search · merging · open in another window');
    expect(
      worktreeDescription(
        info('x', {
          worktree: { path: '/work/x', sha: 'abcdef1234', main: false, bare: false, locked: '' },
          elsewhere: [
            { name: 'a', unsaved: 0 },
            { name: 'b', unsaved: 0 },
          ],
        }),
      ),
    ).toBe('detached at abcdef1 · locked · open in 2 other windows');
  });

  it('says when the folder is missing', () => {
    expect(worktreeDescription(info('gone', { missing: true }))).toBe('folder is missing');
  });
});
