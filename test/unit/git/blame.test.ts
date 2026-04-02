import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { blameEditedText } from '../../../src/extension/blame/edited-text';
import {
  blameFile,
  commitMessage,
  parseBlamePorcelain,
  UNCOMMITTED_SHA,
  unquotePath,
} from '../../../src/extension/git/blame';
import { GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let root: string;
const shas: Record<string, string> = {};

/** Runs git in the test repo as `person`, at a fixed date. */
function run(person: 'alice' | 'bob' | 'carol', date: string, ...args: string[]): string {
  const name = { alice: 'Alice Ng', bob: 'Bob Okafor', carol: 'Carol Diaz' }[person];
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: `${person}@example.com`,
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: `${person}@example.com`,
    GIT_COMMITTER_DATE: date,
  };
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
}

function commit(person: 'alice' | 'bob' | 'carol', date: string, message: string): string {
  run(person, date, 'add', '-A');
  run(person, date, 'commit', '-q', '-m', message);
  return run(person, date, 'rev-parse', 'HEAD');
}

const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

beforeAll(() => {
  // GitRunner passes this process's environment to git: keep the user's global config out.
  process.env.GIT_CONFIG_GLOBAL = devNull;
  root = mkdtempSync(join(tmpdir(), 'lineage-blame-'));
  run('alice', '2025-01-01T10:00:00Z', 'init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.py'), 'x = 1\ny = 2\nz = 3\n');
  shas.first = commit('alice', '2025-01-01T10:00:00Z', 'Add a.py');
  writeFileSync(join(root, 'a.py'), 'x = 1\ny = 20\nz = 3\n');
  shas.second = commit('bob', '2025-02-01T10:00:00Z', 'Change y\n\nBecause 2 was too small.');
  writeFileSync(join(root, 'a.py'), 'x = 1\ny = 20\nz =  3\n');
  shas.reformat = commit('carol', '2025-03-01T10:00:00Z', 'Reformat');
  writeFileSync(join(root, '.git-blame-ignore-revs'), `${shas.reformat}\n`);
  commit('carol', '2025-03-02T10:00:00Z', 'Ignore the reformat in blame');
  run('alice', '2025-04-01T10:00:00Z', 'mv', 'a.py', 'b.py');
  shas.rename = commit('alice', '2025-04-01T10:00:00Z', 'Rename a.py to b.py');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('blameFile', () => {
  it('blames each line, following the rename', async () => {
    const { lines } = await blameFile(git, root, { path: 'b.py' });
    expect(lines.map((line) => line.commit.author)).toEqual([
      'Alice Ng',
      'Bob Okafor',
      'Carol Diaz',
    ]);
    const bob = lines[1]?.commit;
    expect(bob).toMatchObject({
      sha: shas.second,
      authorEmail: 'bob@example.com',
      authorTime: Date.parse('2025-02-01T10:00:00Z'),
      summary: 'Change y',
      path: 'a.py',
      previous: { sha: shas.first, path: 'a.py' },
      uncommitted: false,
    });
    expect(lines[0]?.commit.previous).toBeUndefined();
  });

  it('blames a revision, with the text of each line', async () => {
    writeFileSync(join(root, 'b.py'), 'edited on disk\n');
    try {
      const blame = await blameFile(git, root, { path: 'b.py', rev: 'HEAD' });
      expect(blame.text).toEqual(['x = 1', 'y = 20', 'z =  3']);
      expect(blame.lines.map((line) => line.commit.sha)).toEqual([
        shas.first,
        shas.second,
        shas.reformat,
      ]);
    } finally {
      run('alice', '2025-04-01T10:00:00Z', 'checkout', '--', 'b.py');
    }
  });

  it('blames unsaved text: edited lines are uncommitted', async () => {
    const committed = await blameFile(git, root, { path: 'b.py', rev: 'HEAD' });
    const { lines } = blameEditedText(committed, 'x = 1\ny = 21\nz =  3\nw = 4\n', 'b.py');
    expect(lines.map((line) => line.commit.uncommitted)).toEqual([false, true, false, true]);
    expect(lines[1]?.commit.sha).toBe(UNCOMMITTED_SHA);
    expect(lines[2]?.commit.sha).toBe(shas.reformat);
  });

  it('skips commits listed in .git-blame-ignore-revs when asked', async () => {
    const plain = await blameFile(git, root, { path: 'b.py' });
    const ignoring = await blameFile(git, root, { path: 'b.py', useIgnoreRevsFile: true });
    expect(plain.lines[2]?.commit.sha).toBe(shas.reformat);
    expect(ignoring.lines[2]?.commit.sha).toBe(shas.first);
  });

  it('reads the full commit message', async () => {
    expect(await commitMessage(git, root, shas.second as string)).toBe(
      'Change y\n\nBecause 2 was too small.',
    );
  });
});

describe('parseBlamePorcelain', () => {
  it('reuses commit details for later lines of the same commit', () => {
    const sha = 'a'.repeat(40);
    const output = [
      `${sha} 1 1 2`,
      'author Alice Ng',
      'author-mail <alice@example.com>',
      'author-time 1700000000',
      'summary First',
      'filename "src/\\303\\274.py"',
      '\tline one',
      `${sha} 2 2`,
      '\tline two',
      '',
    ].join('\n');
    const { lines, commits, text } = parseBlamePorcelain(output);
    expect(commits.size).toBe(1);
    expect(lines).toHaveLength(2);
    expect(text).toEqual(['line one', 'line two']);
    expect(lines[1]).toMatchObject({
      originalLine: 2,
      commit: { author: 'Alice Ng', path: 'src/ü.py' },
    });
  });

  it('drops CRLF line endings and a byte order mark from the text', () => {
    const sha = 'b'.repeat(40);
    const output = [
      `${sha} 1 1 2`,
      'author Alice Ng',
      'summary First',
      'filename a.py',
      '\t\uFEFFfirst\r',
      `${sha} 2 2`,
      '\tsecond\r',
      '',
    ].join('\n');
    expect(parseBlamePorcelain(output).text).toEqual(['first', 'second']);
  });
});

describe('unquotePath', () => {
  it.each([
    ['plain/path.py', 'plain/path.py'],
    ['"src/\\303\\274n\\303\\257.py"', 'src/ünï.py'],
    ['"name with \\"quotes\\".py"', 'name with "quotes".py'],
    ['"tab\\there"', 'tab\there'],
  ])('%s → %s', (quoted, expected) => {
    expect(unquotePath(quoted)).toBe(expected);
  });
});
