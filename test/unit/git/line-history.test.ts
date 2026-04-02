import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lineHistory, parseLineLog } from '../../../src/extension/git/log';
import { GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let root: string;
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

function commit(date: string, message: string, file?: string, lines?: string[]): void {
  if (file && lines) writeFileSync(join(root, file), `${lines.join('\n')}\n`);
  run(date, 'add', '-A');
  run(date, 'commit', '-q', '-m', message);
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  root = mkdtempSync(join(tmpdir(), 'lineage-line-history-'));
  run('2025-01-01T10:00:00Z', 'init', '-q', '-b', 'main');
  commit('2025-01-01T10:00:00Z', 'Add f.py', 'f.py', ['a', 'b', 'c', 'd', 'e', 'f']);
  commit('2025-01-02T10:00:00Z', 'Change b', 'f.py', ['a', 'B', 'c', 'd', 'e', 'f']);
  commit('2025-01-03T10:00:00Z', 'Change e', 'f.py', ['a', 'B', 'c', 'd', 'E', 'f']);
  run('2025-01-04T10:00:00Z', 'mv', 'f.py', 'g.py');
  commit('2025-01-04T10:00:00Z', 'Rename f.py to g.py');
  commit('2025-01-05T10:00:00Z', 'Add an import', 'g.py', [
    'import x',
    'a',
    'B',
    'c',
    'd',
    'E',
    'f',
  ]);
  commit('2025-01-06T10:00:00Z', 'Change c', 'g.py', ['import x', 'a', 'B', 'C', 'd', 'E', 'f']);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('lineHistory', () => {
  it('lists the commits that changed the lines, following them across moves and the rename', async () => {
    // a, B, C: lines 2-4 of g.py.
    const history = await lineHistory(git, root, 'g.py', { start: 1, end: 4 });
    expect(history.map((r) => [r.summary, r.status, r.path, r.previousPath, r.lines])).toEqual([
      [
        'Change c',
        'M',
        'g.py',
        'g.py',
        { before: { start: 1, end: 4 }, after: { start: 1, end: 4 } },
      ],
      [
        'Change b',
        'M',
        'f.py',
        'f.py',
        { before: { start: 0, end: 3 }, after: { start: 0, end: 3 } },
      ],
      [
        'Add f.py',
        'A',
        'f.py',
        undefined,
        { before: { start: 0, end: 0 }, after: { start: 0, end: 3 } },
      ],
    ]);
    expect(history[0]?.parents).toHaveLength(1);
  });

  it('starts from another commit', async () => {
    const history = await lineHistory(git, root, 'f.py', { start: 4, end: 5 }, 'HEAD~3');
    expect(history.map((r) => r.summary)).toEqual(['Change e', 'Add f.py']);
  });

  it('is empty for no lines, and throws for a file that is not in the commit', async () => {
    expect(await lineHistory(git, root, 'g.py', { start: 2, end: 2 })).toEqual([]);
    await expect(lineHistory(git, root, 'new.py', { start: 0, end: 1 })).rejects.toThrow();
  });
});

describe('parseLineLog', () => {
  const header = (sha: string, parents: string, summary: string) =>
    `\x1e${sha}\x1f${parents}\x1fAlice\x1fa@example.com\x1f1700000000\x1fAlice\x1fa@example.com\x1f1700000000\x1f${summary}\n\n`;
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((x) => x.repeat(40)) as [
    string,
    string,
    string,
    string,
  ];

  it('reads renames, file names that look like removed lines, and short hunk headers', () => {
    const output = [
      header(a, b, 'Rename and change'),
      'diff --git a/old.sql b/new.sql\n--- a/old.sql\n+++ b/new.sql\n@@ -5 +7,2 @@\n--- comment\n+-- note\n+x\n',
      header(b, c, 'Change'),
      'diff --git a/old.sql b/old.sql\n--- a/old.sql\n+++ b/old.sql\n@@ -1,3 +1,4 @@ select\n x\n+y\n',
    ].join('');
    expect(
      parseLineLog(output, 'new.sql').map((r) => [r.status, r.path, r.previousPath, r.lines]),
    ).toEqual([
      ['R', 'new.sql', 'old.sql', { before: { start: 4, end: 5 }, after: { start: 6, end: 8 } }],
      ['M', 'old.sql', 'old.sql', { before: { start: 0, end: 3 }, after: { start: 0, end: 4 } }],
    ]);
  });

  it('reads quoted file names and names with a space', () => {
    const output = [
      header(a, b, 'Rename'),
      'diff --git "a/\\303\\274 old.py" "b/\\303\\274 new.py"\n',
      '--- "a/\\303\\274 old.py"\t\n+++ "b/\\303\\274 new.py"\t\n@@ -1 +1 @@\n-x\n+y\n',
    ].join('');
    expect(parseLineLog(output, 'ü new.py')[0]).toMatchObject({
      status: 'R',
      path: 'ü new.py',
      previousPath: 'ü old.py',
    });
  });

  it('gives a merge without a patch the path the newer commits came from', () => {
    const output = [
      header(a, b, 'Rename'),
      'diff --git a/old.py b/new.py\n--- a/old.py\n+++ b/new.py\n@@ -1,2 +1,2 @@\n-x\n+y\n z\n',
      header(b, `${c} ${d}`, 'Merge'),
      '',
      header(c, d, 'Change'),
      'diff --git a/old.py b/old.py\n--- a/old.py\n+++ b/old.py\n@@ -1,2 +1,2 @@\n-w\n+x\n z\n',
    ].join('');
    const merge = parseLineLog(output, 'new.py')[1];
    expect(merge).toMatchObject({ path: 'old.py', previousPath: 'old.py', parents: [c, d] });
    expect(merge?.lines).toBeUndefined();
  });
});
