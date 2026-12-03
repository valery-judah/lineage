import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  branchStatus,
  changedFiles,
  commitDetails,
  commitSummaries,
  compareCommits,
  listCommits,
  parseChangedFiles,
  parseCombinedDiffPaths,
  parseLeftRightCount,
  refsContaining,
  resolvedFiles,
  revList,
} from '../../../src/extension/git/commits';
import { GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let base: string;
let root: string;
let other: string;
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

function commit(cwd: string, date: string, message: string): string {
  run(cwd, date, 'add', '-A');
  run(cwd, date, 'commit', '-q', '-m', message);
  return run(cwd, date, 'rev-parse', 'HEAD');
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  base = mkdtempSync(join(tmpdir(), 'lineage-commits-'));
  root = join(base, 'repo');
  other = join(base, 'other');
  const origin = join(base, 'origin.git');
  mkdirSync(root);
  run(base, '2025-01-01T10:00:00Z', 'init', '-q', '--bare', '-b', 'main', origin);
  run(root, '2025-01-01T10:00:00Z', 'init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.py'), 'x = 1\ny = 2\n');
  writeFileSync(join(root, 'logo.bin'), Buffer.from([0, 1, 2, 3]));
  shas.first = commit(root, '2025-01-01T10:00:00Z', 'Add a.py and logo');
  run(root, '2025-01-01T10:00:00Z', 'remote', 'add', 'origin', origin);
  run(root, '2025-01-01T10:00:00Z', 'push', '-q', '-u', 'origin', 'main');

  // Someone else pushes one commit.
  run(base, '2025-01-02T10:00:00Z', 'clone', '-q', origin, other);
  writeFileSync(join(other, 'c.txt'), 'theirs\n');
  commit(other, '2025-01-02T10:00:00Z', 'Their change');
  run(other, '2025-01-02T10:00:00Z', 'push', '-q', 'origin', 'main');
  run(root, '2025-01-03T10:00:00Z', 'fetch', '-q', 'origin');

  // Two local commits that aren't pushed: a rename with an edit, and a deletion.
  run(root, '2025-01-03T10:00:00Z', 'mv', 'a.py', 'b.py');
  writeFileSync(join(root, 'b.py'), 'x = 1\ny = 3\n');
  writeFileSync(join(root, 'logo.bin'), Buffer.from([0, 1, 2, 4]));
  shas.rename = commit(root, '2025-01-03T10:00:00Z', 'Rename a.py to b.py\n\nAnd change y.');
  rmSync(join(root, 'logo.bin'));
  shas.delete = commit(root, '2025-01-04T10:00:00Z', 'Remove the logo');
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('listCommits', () => {
  it('lists commits newest first, with paging', async () => {
    const all = await listCommits(git, root, { revision: 'HEAD', limit: 10 });
    expect(all.map((c) => c.summary)).toEqual([
      'Remove the logo',
      'Rename a.py to b.py',
      'Add a.py and logo',
    ]);
    expect(all[2]).toMatchObject({
      sha: shas.first,
      parents: [],
      author: 'Alice Ng',
      authorTime: Date.parse('2025-01-01T10:00:00Z'),
    });
    const page = await listCommits(git, root, { revision: 'HEAD', limit: 1, skip: 1 });
    expect(page.map((c) => c.sha)).toEqual([shas.rename]);
  });

  it('lists incoming commits with a range', async () => {
    const incoming = await listCommits(git, root, { revision: 'HEAD..@{upstream}', limit: 10 });
    expect(incoming.map((c) => c.summary)).toEqual(['Their change']);
  });
});

describe('branchStatus and revList', () => {
  it('reports the branch, its upstream, and ahead/behind counts', async () => {
    expect(await branchStatus(git, root)).toEqual({
      branch: 'main',
      head: shas.delete,
      upstream: 'origin/main',
      ahead: 2,
      behind: 1,
    });
    expect(await revList(git, root, '@{upstream}..HEAD')).toEqual([shas.delete, shas.rename]);
  });

  it('reports a detached HEAD without branch or upstream', async () => {
    const status = await branchStatus(git, other);
    expect(status).toMatchObject({ branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0 });
    run(other, '2025-01-05T10:00:00Z', 'checkout', '-q', '--detach');
    expect(await branchStatus(git, other)).toEqual({
      head: expect.any(String),
      ahead: 0,
      behind: 0,
    });
  });

  it('names an upstream branch that is gone', async () => {
    run(other, '2025-01-05T10:00:00Z', 'switch', '-q', '-c', 'gone');
    run(other, '2025-01-05T10:00:00Z', 'config', 'branch.gone.remote', 'origin');
    run(other, '2025-01-05T10:00:00Z', 'config', 'branch.gone.merge', 'refs/heads/gone');
    expect(await branchStatus(git, other)).toEqual({
      branch: 'gone',
      head: expect.any(String),
      goneUpstream: 'origin/gone',
      ahead: 0,
      behind: 0,
    });
  });
});

describe('compareCommits', () => {
  it('lists the commits only in each side, with their counts', async () => {
    const { onlyInA, onlyInB } = await compareCommits(git, root, 'HEAD', 'origin/main', 10);
    expect(onlyInA.commits.map((c) => c.summary)).toEqual([
      'Remove the logo',
      'Rename a.py to b.py',
    ]);
    expect(onlyInA.total).toBe(2);
    expect(onlyInB.commits.map((c) => c.summary)).toEqual(['Their change']);
    expect(onlyInB.total).toBe(1);
  });

  it('counts the commits past the limit', async () => {
    const { onlyInA, onlyInB } = await compareCommits(git, root, 'HEAD', shas.first ?? '', 1);
    expect(onlyInA.commits.map((c) => c.sha)).toEqual([shas.delete]);
    expect(onlyInA.total).toBe(2);
    expect(onlyInB).toEqual({ commits: [], total: 0 });
  });

  it('parses the left and right counts', () => {
    expect(parseLeftRightCount('1\t8\n')).toEqual({ left: 1, right: 8 });
    expect(parseLeftRightCount('')).toEqual({ left: 0, right: 0 });
  });
});

describe('commitDetails', () => {
  it('reads the message, people, and changed files with line counts', async () => {
    const details = await commitDetails(git, root, shas.rename as string);
    expect(details).toMatchObject({
      sha: shas.rename,
      summary: 'Rename a.py to b.py',
      message: 'Rename a.py to b.py\n\nAnd change y.',
      author: 'Alice Ng',
      committer: 'Bob Okafor',
    });
    expect(details.files).toEqual([
      { status: 'R', previousPath: 'a.py', path: 'b.py', added: 1, deleted: 1 },
      { status: 'M', path: 'logo.bin' },
    ]);
  });

  it('lists everything as added for the first commit, and deletions', async () => {
    const first = await commitDetails(git, root, shas.first as string);
    expect(first.files).toEqual([
      { status: 'A', path: 'a.py', added: 2, deleted: 0 },
      { status: 'A', path: 'logo.bin' },
    ]);
    const deletion = await commitDetails(git, root, shas.delete as string);
    expect(deletion.files).toEqual([{ status: 'D', path: 'logo.bin' }]);
  });
});

describe('refsContaining', () => {
  it('lists the branches, remote branches, and tags with the commit, current branch first', async () => {
    run(root, '2025-01-05T10:00:00Z', 'tag', 'v1.0.0', shas.first as string);
    try {
      expect(await refsContaining(git, root, shas.first as string)).toEqual([
        { kind: 'branch', name: 'main', current: true },
        { kind: 'remote', name: 'origin/main' },
        { kind: 'tag', name: 'v1.0.0' },
      ]);
      expect(await refsContaining(git, root, shas.delete as string)).toEqual([
        { kind: 'branch', name: 'main', current: true },
      ]);
      expect(await refsContaining(git, root, shas.first as string, { tags: false })).toEqual([
        { kind: 'branch', name: 'main', current: true },
        { kind: 'remote', name: 'origin/main' },
      ]);
    } finally {
      run(root, '2025-01-05T10:00:00Z', 'tag', '-d', 'v1.0.0');
    }
  });
});

describe('parseChangedFiles', () => {
  it('handles paths with spaces and tabs (not quoted with -z)', () => {
    const files = parseChangedFiles(
      'M\0dir/a b.py\0R090\0old\tname.py\0new name.py\0',
      '3\t1\tdir/a b.py\0' + '2\t2\t\0old\tname.py\0new name.py\0',
    );
    expect(files).toEqual([
      { status: 'M', path: 'dir/a b.py', added: 3, deleted: 1 },
      { status: 'R', previousPath: 'old\tname.py', path: 'new name.py', added: 2, deleted: 2 },
    ]);
  });
});

describe('merges', () => {
  let merge: string;
  let mergeRoot: string;

  beforeAll(() => {
    mergeRoot = join(base, 'merge');
    mkdirSync(mergeRoot);
    const date = '2025-02-01T10:00:00Z';
    run(mergeRoot, date, 'init', '-q', '-b', 'main');
    writeFileSync(join(mergeRoot, 'both.txt'), '1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n');
    writeFileSync(join(mergeRoot, 'conflict.txt'), 'a\nb\nc\n');
    commit(mergeRoot, date, 'Base');
    run(mergeRoot, date, 'switch', '-q', '-c', 'side');
    writeFileSync(join(mergeRoot, 'both.txt'), '1\n2\n3\n4\n5\n6\n7\n8\n9\nten\n');
    writeFileSync(join(mergeRoot, 'conflict.txt'), 'a\nB side\nc\n');
    writeFileSync(join(mergeRoot, 'side.txt'), 'side\n');
    commit(mergeRoot, date, 'Side');
    run(mergeRoot, date, 'switch', '-q', 'main');
    writeFileSync(join(mergeRoot, 'both.txt'), 'one\n2\n3\n4\n5\n6\n7\n8\n9\n10\n');
    writeFileSync(join(mergeRoot, 'conflict.txt'), 'a\nB main\nc\n');
    commit(mergeRoot, date, 'Main');
    try {
      run(mergeRoot, date, 'merge', 'side');
    } catch {
      // The merge stops on conflict.txt.
    }
    writeFileSync(join(mergeRoot, 'conflict.txt'), 'a\nB both\nc\n');
    run(mergeRoot, date, 'add', '-A');
    run(mergeRoot, date, 'commit', '-q', '--no-edit');
    merge = run(mergeRoot, date, 'rev-parse', 'HEAD');
  });

  it('lists the files the merge resolved, leaving out files merged cleanly', async () => {
    expect(await resolvedFiles(git, mergeRoot, merge)).toEqual(['conflict.txt']);
  });

  it('compares the merge with its second parent', async () => {
    const files = await changedFiles(git, mergeRoot, `${merge}^2`, merge);
    expect(files.map((file) => file.path)).toEqual(['both.txt', 'conflict.txt']);
    const first = await changedFiles(git, mergeRoot, `${merge}^1`, merge);
    expect(first.map((file) => file.path)).toEqual(['both.txt', 'conflict.txt', 'side.txt']);
  });

  it('reads the summaries of commits', async () => {
    const parents = run(
      mergeRoot,
      '2025-02-01T10:00:00Z',
      'rev-parse',
      `${merge}^1`,
      `${merge}^2`,
    ).split('\n');
    const summaries = await commitSummaries(git, mergeRoot, parents);
    expect(parents.map((parent) => summaries.get(parent))).toEqual(['Main', 'Side']);
  });

  it('reads quoted paths in a combined diff', () => {
    expect(
      parseCombinedDiffPaths('diff --cc a.py\nindex 1,2..3\ndiff --cc "src/\\303\\274.py"\n'),
    ).toEqual(['a.py', 'src/ü.py']);
  });
});
