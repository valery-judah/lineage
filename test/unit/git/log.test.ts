import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fileAtRevision,
  fileHistory,
  fileLineCounts,
  listRefs,
  parseFileLog,
  parseLineCounts,
  parseRefs,
  parseTags,
  tagsByCommit,
} from '../../../src/extension/git/log';
import { GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let root: string;
const shas: Record<string, string> = {};
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(date: string, ...args: string[]): string {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Alice Ng',
    GIT_AUTHOR_EMAIL: 'alice@example.com',
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: 'Alice Ng',
    GIT_COMMITTER_EMAIL: 'alice@example.com',
    GIT_COMMITTER_DATE: date,
  };
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
}

function commit(date: string, message: string): string {
  run(date, 'add', '-A');
  run(date, 'commit', '-q', '-m', message);
  return run(date, 'rev-parse', 'HEAD');
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  root = mkdtempSync(join(tmpdir(), 'lineage-log-'));
  run('2025-01-01T10:00:00Z', 'init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.py'), 'x = 1\n');
  shas.add = commit('2025-01-01T10:00:00Z', 'Add a.py');
  writeFileSync(join(root, 'other.txt'), 'unrelated\n');
  commit('2025-01-15T10:00:00Z', 'Unrelated change');
  writeFileSync(join(root, 'a.py'), 'x = 2\n');
  shas.change = commit('2025-02-01T10:00:00Z', 'Change x');
  run('2025-03-01T10:00:00Z', 'tag', 'v1.0');
  run('2025-03-01T10:00:00Z', 'mv', 'a.py', 'b.py');
  shas.rename = commit('2025-03-01T10:00:00Z', 'Rename a.py to b.py');
  run('2025-03-02T10:00:00Z', 'branch', 'feature/x');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('fileHistory', () => {
  it('lists the commits that changed the file, newest first, across the rename', async () => {
    const history = await fileHistory(git, root, 'b.py');
    expect(history.map((r) => [r.summary, r.status, r.path, r.previousPath])).toEqual([
      ['Rename a.py to b.py', 'R', 'b.py', 'a.py'],
      ['Change x', 'M', 'a.py', 'a.py'],
      ['Add a.py', 'A', 'a.py', undefined],
    ]);
    expect(history[1]).toMatchObject({
      sha: shas.change,
      parents: [expect.any(String)],
      author: 'Alice Ng',
      authorTime: Date.parse('2025-02-01T10:00:00Z'),
    });
    expect(history[2]?.parents).toEqual([]);
  });
});

describe('fileLineCounts', () => {
  it('counts the lines each commit added and deleted, across the rename', async () => {
    const counts = await fileLineCounts(git, root, 'b.py');
    expect(counts.get(shas.add as string)).toEqual({ added: 1, deleted: 0 });
    expect(counts.get(shas.change as string)).toEqual({ added: 1, deleted: 1 });
    expect(counts.get(shas.rename as string)).toEqual({ added: 0, deleted: 0 });
    expect(counts.size).toBe(3);
  });
});

describe('fileAtRevision', () => {
  it('reads the file at a commit or ref, and is undefined where it does not exist', async () => {
    expect(await fileAtRevision(git, root, shas.add as string, 'a.py')).toBe('x = 1\n');
    expect(await fileAtRevision(git, root, 'v1.0', 'a.py')).toBe('x = 2\n');
    expect(await fileAtRevision(git, root, 'v1.0', 'b.py')).toBeUndefined();
  });
});

describe('listRefs', () => {
  it('lists branches, then tags', async () => {
    const refs = await listRefs(git, root);
    expect(refs.map((r) => [r.kind, r.name])).toEqual([
      ['branch', 'feature/x'],
      ['branch', 'main'],
      ['tag', 'v1.0'],
    ]);
  });

  it('marks the branch that’s checked out', async () => {
    const refs = await listRefs(git, root);
    const head = run('2025-01-01T00:00:00Z', 'rev-parse', '--abbrev-ref', 'HEAD').trim();
    expect(refs.filter((r) => r.current).map((r) => r.name)).toEqual([head]);
  });
});

describe('parsers', () => {
  it('parseFileLog unquotes unusual paths and keeps "|" in summaries', () => {
    const output = `\x1e${'a'.repeat(40)}\x1f\x1fAlice\x1fa@example.com\x1f1700000000\x1fCarol\x1fc@example.com\x1f1700000100\x1fA | B\n\nA\t"\\303\\274.py"\n`;
    expect(parseFileLog(output)).toEqual([
      expect.objectContaining({
        summary: 'A | B',
        path: 'ü.py',
        status: 'A',
        parents: [],
        authorTime: 1700000000000,
        committer: 'Carol',
        committerTime: 1700000100000,
      }),
    ]);
  });

  it('parseLineCounts reads renames and marks binary files', () => {
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    const c = 'c'.repeat(40);
    const output = `\x1e${a}\n\n3\t1\tsrc/{old.py => new.py}\n\x1e${b}\n\n-\t-\tlogo.png\n\x1e${c}\n`;
    expect([...parseLineCounts(output)]).toEqual([
      [a, { added: 3, deleted: 1 }],
      [b, { added: 0, deleted: 0, binary: true }],
    ]);
  });

  it('parseRefs skips remote HEAD and orders remotes between branches and tags', () => {
    const output = [
      'refs/tags/v1\x1f100\x1ftag',
      'refs/remotes/origin/HEAD\x1f300\x1fhead',
      'refs/remotes/origin/main\x1f300\x1fremote',
      'refs/heads/main\x1f200\x1flocal',
    ].join('\n');
    expect(parseRefs(output).map((r) => `${r.kind}:${r.name}`)).toEqual([
      'branch:main',
      'remote:origin/main',
      'tag:v1',
    ]);
  });

  it('parseRefs reads which branch is checked out', () => {
    const output = [
      'refs/heads/main\x1f200\x1flocal\x1f*',
      'refs/heads/side\x1f100\x1fside\x1f ',
    ].join('\n');
    expect(parseRefs(output).map((r) => [r.name, r.current ?? false])).toEqual([
      ['main', true],
      ['side', false],
    ]);
  });
});

// Runs last: it adds tags, which the ref listings above don't expect.
describe('tags', () => {
  it('maps lightweight and annotated tags to their commits', async () => {
    run('2025-04-01T10:00:00Z', 'tag', '-a', 'v0.9', '-m', 'First release', shas.add as string);
    run('2025-04-01T10:00:00Z', 'tag', 'also-v1', shas.change as string);
    const tags = await tagsByCommit(git, root);
    expect(tags.get(shas.add as string)).toEqual(['v0.9']);
    expect(tags.get(shas.change as string)).toEqual(['also-v1', 'v1.0']);
    expect(tags.has(shas.rename as string)).toBe(false);
  });

  it('parseTags uses the peeled commit of annotated tags', () => {
    const output = ['c1\x1f\x1frefs/tags/light', 't2\x1fc2\x1frefs/tags/annotated', ''].join('\n');
    expect(parseTags(output)).toEqual(
      new Map([
        ['c1', ['light']],
        ['c2', ['annotated']],
      ]),
    );
  });
});
