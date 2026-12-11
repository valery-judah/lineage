import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GitRunner } from '../../../src/extension/git/runner';
import {
  type CommitsContents,
  type CommitsNode,
  type CommitsRequest,
  readCommitsContents,
} from '../../../src/extension/views/commits-contents';

const git = new GitRunner('git');
let base: string;
let root: string;
let worktree: string;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(cwd: string, ...args: string[]): string {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' };
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

function commit(cwd: string, file: string, text: string, message: string): void {
  writeFileSync(join(cwd, file), text);
  run(cwd, 'add', file);
  run(cwd, 'commit', '-q', '-m', message);
}

// main has three commits. The worktree's branch left it after two, and has two of its own.
beforeEach(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  base = realpathSync(mkdtempSync(join(tmpdir(), 'lineage-commits-contents-')));
  root = join(base, 'repo');
  worktree = join(base, 'wt');
  mkdirSync(root);
  run(root, 'init', '-q', '-b', 'main');
  run(root, 'config', 'user.name', 'Alice Ng');
  run(root, 'config', 'user.email', 'alice@example.com');
  commit(root, 'a.txt', 'one\n', 'First');
  commit(root, 'b.txt', 'one\n', 'Second');
  run(root, 'worktree', 'add', '-q', '-b', 'feature', worktree);
  commit(root, 'c.txt', 'one\n', 'Third, on main');
  commit(worktree, 'd.txt', 'one\n', 'Start the feature');
  commit(worktree, 'a.txt', 'one\ntwo\n', 'Finish the feature');
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

/** Reads what the view shows for a folder, by default only the branch's own commits. */
function read(folder: string, request: Partial<CommitsRequest> = {}): Promise<CommitsContents> {
  return readCommitsContents(git, {
    root,
    folder,
    otherWorktree: folder !== root,
    mode: 'own',
    baseBranch: '',
    limit: 50,
    operations: true,
    ...request,
  });
}

function kinds({ nodes }: CommitsContents): string[] {
  return nodes.map((node) => node.kind);
}

function commits({ nodes }: CommitsContents): string[] {
  return nodes.flatMap((node) => (node.kind === 'commit' ? [node.commit.summary] : []));
}

function nodeOf<K extends CommitsNode['kind']>(
  { nodes }: CommitsContents,
  kind: K,
): CommitsNode & { kind: K } {
  const node = nodes.find((each) => each.kind === kind);
  if (!node) throw new Error(`No ${kind} row`);
  return node as CommitsNode & { kind: K };
}

describe('readCommitsContents', () => {
  it('lists what the base branch doesn’t have: commits, and files with uncommitted ones', async () => {
    writeFileSync(join(worktree, 'b.txt'), 'changed\n');
    writeFileSync(join(worktree, 'e.txt'), 'new\n');
    const contents = await read(worktree);
    expect(contents).toMatchObject({ description: 'wt · since main', mode: 'own' });
    expect(contents.message).toBeUndefined();
    expect(kinds(contents)).toEqual(['status', 'changes', 'newOnBase', 'commit', 'commit']);
    expect(commits(contents)).toEqual(['Finish the feature', 'Start the feature']);
    expect(nodeOf(contents, 'status')).toMatchObject({
      worktree: 'wt',
      since: { base: 'main', ahead: 2, behind: 1 },
    });
    expect(nodeOf(contents, 'newOnBase')).toMatchObject({ count: 1, base: { name: 'main' } });
    const { files } = nodeOf(contents, 'changes').since;
    expect(files.map(({ path, status, state }) => [path, status, state])).toEqual([
      ['a.txt', 'M', undefined],
      ['b.txt', 'M', 'uncommitted'],
      ['d.txt', 'A', undefined],
      ['e.txt', 'U', 'uncommitted'],
    ]);
  });

  it('lists the branch’s whole history when all commits are asked for', async () => {
    const contents = await read(worktree, { mode: 'all' });
    expect(contents).toMatchObject({ description: 'wt', mode: 'all' });
    expect(kinds(contents)).toEqual(['status', 'commit', 'commit', 'commit', 'commit']);
    expect(nodeOf(contents, 'status').since).toBeUndefined();
  });

  it('has nothing to compare on the base branch itself', async () => {
    const contents = await read(root);
    expect(contents.description).toBe('repo');
    expect(contents.mode).toBeUndefined();
    expect(commits(contents)).toEqual(['Third, on main', 'Second', 'First']);
    expect(nodeOf(contents, 'status').worktree).toBeUndefined();
  });

  it('says so when the worktree has nothing of its own', async () => {
    const fresh = join(base, 'fresh');
    run(root, 'worktree', 'add', '-q', '-b', 'fresh', fresh);
    const contents = await read(fresh);
    expect(kinds(contents)).toEqual(['status']);
    expect(contents.message).toBe('No commits or changes that main doesn’t have.');

    const detached = join(base, 'detached');
    run(root, 'worktree', 'add', '-q', '--detach', detached, 'main~1');
    const older = await read(detached);
    expect(kinds(older)).toEqual(['status', 'newOnBase']);
    expect(older.message).toBe('No commits or changes that main doesn’t have.');
  });

  it('compares with the branch that the settings name, and says when it’s missing', async () => {
    run(root, 'branch', 'develop', 'feature~1');
    const contents = await read(worktree, { baseBranch: 'develop' });
    expect(contents.description).toBe('wt · since develop');
    expect(commits(contents)).toEqual(['Finish the feature']);

    const missing = await read(worktree, { baseBranch: 'nope' });
    expect(missing.message).toBe('Couldn’t find the base branch nope.');
    expect(missing.mode).toBeUndefined();
    expect(commits(missing)).toHaveLength(4);
  });

  it('marks the commits to push', async () => {
    const origin = join(base, 'origin.git');
    run(base, 'init', '-q', '--bare', '-b', 'main', origin);
    run(root, 'remote', 'add', 'origin', origin);
    run(root, 'push', '-q', 'origin', 'feature~1:refs/heads/feature');
    run(root, 'fetch', '-q', 'origin');
    run(root, 'branch', '-q', '-u', 'origin/feature', 'feature');
    const { nodes } = await read(worktree);
    const unpushed = nodes.flatMap((node) => (node.kind === 'commit' ? [node.unpushed] : []));
    expect(unpushed).toEqual([true, false]);
  });

  it('lists the commits page by page', async () => {
    const contents = await read(worktree, { limit: 1 });
    expect(kinds(contents)).toEqual(['status', 'changes', 'newOnBase', 'commit', 'more']);
    expect(commits(contents)).toEqual(['Finish the feature']);
  });

  it('starts with a merge in progress, when merges are shown', async () => {
    commit(root, 'a.txt', 'one\nthree\n', 'Change the same line');
    expect(() => run(worktree, 'merge', '-q', 'main')).toThrow();
    const contents = await read(worktree);
    expect(kinds(contents)[0]).toBe('operation');
    expect(nodeOf(contents, 'operation')).toMatchObject({ folder: worktree, conflicts: 1 });
    const conflict = nodeOf(contents, 'changes').since.files.find((file) => file.path === 'a.txt');
    expect(conflict?.state).toBe('conflict');
    expect(kinds(await read(worktree, { operations: false }))[0]).toBe('status');
  });

  it('says when there are no commits yet', async () => {
    const empty = join(base, 'empty');
    mkdirSync(empty);
    run(empty, 'init', '-q', '-b', 'main');
    expect(await read(empty, { root: empty, otherWorktree: false })).toEqual({
      nodes: [],
      description: 'empty',
      message: 'This repository has no commits yet.',
    });
    expect((await read(empty, { root: empty })).message).toBe('This worktree has no commits yet.');
  });
});
